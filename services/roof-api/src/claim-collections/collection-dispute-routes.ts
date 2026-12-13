import {invoiceReminderHolds} from './invoice-reminder-holds.js';
import {invoiceCollectionTimeline} from './invoice-collection-timeline.js';
import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {id,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {appendEntry,assertJournalHead,collectionJobAccess,disputeTable,invoiceTable,journalPage,makeEntry,pageLimit,promiseTable,replayId,requestDigest,verifyNewEvidence} from './collection-job-journal.js';
import {checkInvoiceIdentity,invoiceFacts,invoiceHistory,invoiceInput,invoiceSourceCurrent,invoiceTransition} from './collection-invoice-payers.js';
import {disputeHistory,disputeInput,disputeTransition,invoiceBalances,openingFacts} from './collection-payer-disputes.js';
import {nativeInvoice,nativeInvoiceRows} from './collection-native-invoices.js';
import {fileConflict,fileCorrupt} from './depreciation-errors.js';
import {followupFacts} from './dispute-followups.js';
import {disputeResolutionView,isResolution,resolutionFacts} from './dispute-resolutions.js';
import {hasPromises,promiseHistory} from './collection-promises.js';

async function invoicePresentation(c:PoolClient,job:V,item:V,now:RequestContext,writable:boolean){
  const sourceCurrent=await invoiceSourceCurrent(c,job,item);
  const balances=await invoiceBalances(c,job,item);
  const portionBalances=sourceCurrent?balances:balances.map(p=>({...p,availableCents:'0'}));
  return {...item,portionBalances,sourceCurrent,canReview:writable&&item.status==='awaiting_review'&&item.record.actor!==now.subject&&
    (item.record.evidence.kind!=='job_document'||now.grants.includes('documents:read')),canVoid:writable&&item.status==='verified'&&portionBalances.every(p=>p.disputedCents==='0')&&
    !await hasPromises(c,job,'invoice_review_id',item.review.event.id)};
}
const allowNew=(writable:boolean)=>{if(!writable)return fileConflict('Archived jobs cannot accept new collection activity.');};
export function registerCollectionDisputes(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const D='/v1/jobs/:jobId/collection-disputes',opts={preHandler:guard};
  app.get(D+'/native/:invoiceId/reminder-holds',opts,async(request,reply)=>{
    const p=request.params as V,q=request.query as V;exact(q,['version','customer']);return reply.header('Cache-Control','private, no-store').send(await invoiceReminderHolds(pool,context(request),id(p.jobId),id(p.invoiceId),id(q.version),id(q.customer)));
  });
  app.get(D+'/native/:invoiceId/history',opts,async(request,reply)=>{
    const p=request.params as V;return reply.header('Cache-Control','private, no-store').send(await invoiceCollectionTimeline(pool,context(request),p.jobId,p.invoiceId,request.query as V));
  });
  for(const suffix of ['','/:disputeId','/invoices','/invoices/:sourceId','/invoices/native'])app.get(D+suffix,opts,async(request,reply)=>{
    const q=request.query as V,params=request.params as V,ctx=context(request),detail=!!(params.sourceId||params.disputeId);
    exact(q,detail?[]:['afterId','limit'],[]);const after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit);
    const result=await withScope(pool,ctx,async c=>{
      const {job,now,writable}=await collectionJobAccess(c,ctx,id(params.jobId));
      if(suffix==='/invoices/native'){
        const rows=await nativeInvoiceRows(c,job,after,limit+1),items=rows.slice(0,limit);
        return {items,nextAfterId:rows.length>limit?items.at(-1)!.source.invoiceId:null};
      }
      if(params.sourceId){
        const {item,events}=await invoiceHistory(c,job,id(params.sourceId));return {item:await invoicePresentation(c,job,item,now,writable),events};
      }
      if(params.disputeId){
        const {dispute,events}=await disputeHistory(c,job,id(params.disputeId));
        const resolution=disputeResolutionView(dispute);let reopenAvailableCents='0';
        if(resolution.resolvedCents!=='0'&&dispute.status!=='voided'){
          const {item}=await invoiceHistory(c,job,dispute.invoice.sourceId);
          if(item.status==='verified'&&await invoiceSourceCurrent(c,job,item)){
            const portion=(await invoiceBalances(c,job,item))[dispute.payer.payerIndex]!,capacity=BigInt(portion.availableCents),resolved=BigInt(resolution.resolvedCents);
            reopenAvailableCents=String(capacity<resolved?capacity:resolved);
          }
        }
        return {dispute,events,canManage:writable&&dispute.status==='open',canAssignFollowup:writable&&dispute.status==='open',canVoid:writable&&dispute.status==='open'&&dispute.revision===1&&
          !await hasPromises(c,job,'dispute_open_id',dispute.opened.event.id),resolution,reopenAvailableCents,canResolve:writable&&dispute.status==='open',canReopen:writable&&reopenAvailableCents!=='0'};
      }
      const invoices=suffix==='/invoices',page=await journalPage(c,invoices?invoiceTable:disputeTable,job,after,limit),items:V[]=[];
      for(const recordId of page.ids){
        if(invoices){const {item}=await invoiceHistory(c,job,recordId);items.push(await invoicePresentation(c,job,item,now,writable));}
        else items.push((await disputeHistory(c,job,recordId)).dispute);
      }
      return {items,nextAfterId:page.nextAfterId,...(invoices?{canRecord:writable}:{canOpen:writable})};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const suffix of ['/invoices','/invoices/:sourceId'])app.post(D+suffix,opts,async(request,reply)=>{
    exact(request.query as V,[]);const params=request.params as V,ctx=context(request),key=requestKey(request),recordId=params.sourceId?id(params.sourceId):null;
    const cmd=invoiceInput(request.body as V,!recordId);
    const result=await withScope(pool,ctx,async c=>{
      const {job,now,writable}=await collectionJobAccess(c,ctx,id(params.jobId),true),digest=requestDigest(job,recordId,cmd),dup=await replayId(c,invoiceTable,now,job,key,digest);
      if(dup){
        const e=(await invoiceHistory(c,job,dup.record_id)).events.find(e=>e.id===dup.id);if(!e)return fileCorrupt();return {event:e,replayed:true};
      }
      allowNew(writable);
      const prior=recordId?(await invoiceHistory(c,job,recordId)).item:null;
      if(prior)assertJournalHead(cmd,prior);
      if(cmd.action==='record'||cmd.action==='verify')await verifyNewEvidence(c,now,job,prior?.record.evidence??cmd.evidence);
      const at=new Date().toISOString(),data=prior?{reason:cmd.reason}:await invoiceFacts(c,job,cmd,at,true);
      const event=makeEntry(invoiceTable,now,job,prior,cmd.action,data);invoiceTransition(event,prior);
      if(cmd.action==='verify'){
        if(prior!.record.source.kind==='roofus')await nativeInvoice(c,job,prior!.record.source,true);
        await checkInvoiceIdentity(c,job,prior!);
      }
      if(cmd.action==='void'&&((await invoiceBalances(c,job,prior!)).some(p=>p.disputedCents!=='0')||await hasPromises(c,job,'invoice_review_id',prior!.review.event.id)))return fileConflict('Resolve or correct the active dispute or payment promise before voiding the invoice source.');
      await appendEntry(c,invoiceTable,now,event,key,digest);return {event,replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
  for(const suffix of ['','/:disputeId'])app.post(D+suffix,opts,async(request,reply)=>{
    exact(request.query as V,[]);const params=request.params as V,ctx=context(request),key=requestKey(request),recordId=params.disputeId?id(params.disputeId):null;
    const cmd=disputeInput(request.body as V,!recordId);
    const result=await withScope(pool,ctx,async c=>{
      const {job,now,writable}=await collectionJobAccess(c,ctx,id(params.jobId),true),digest=requestDigest(job,recordId,cmd),dup=await replayId(c,disputeTable,now,job,key,digest);
      if(dup){const e=(await disputeHistory(c,job,dup.record_id)).events.find(e=>e.id===dup.id);if(!e)return fileCorrupt();return {event:e,replayed:true};}
      allowNew(writable);const prior=recordId?(await disputeHistory(c,job,recordId)).dispute:null,eventId=randomUUID();
      let data:V,invoiceReview:V;
      if(prior){
        assertJournalHead(cmd,prior);invoiceReview=prior.invoice.review;
        if(cmd.action==='void'&&await hasPromises(c,job,'dispute_open_id',prior.opened.event.id))return fileConflict('Correct its active payment promise before voiding the disputed source.');
        if(isResolution(cmd.action)){
          data=resolutionFacts(cmd,prior,eventId,new Date().toISOString());await verifyNewEvidence(c,now,job,cmd.evidence);
          if(cmd.action==='reopen_resolution'){
            const {item}=await invoiceHistory(c,job,prior.invoice.sourceId),portion=(await invoiceBalances(c,job,item))[prior.payer.payerIndex]!;
            if(!await invoiceSourceCurrent(c,job,item)||BigInt(cmd.amountCents)>BigInt(portion.availableCents))return fileConflict('The current invoice payer has insufficient available disputed capacity for this reopening.');
          }
        }else data=cmd.action==='assign_followup'?followupFacts(cmd,prior):{reason:cmd.reason,sourceReference:cmd.sourceReference};
      }else{
        const {item}=await invoiceHistory(c,job,cmd.invoiceSourceId);
        data=openingFacts(cmd,item,eventId,new Date().toISOString(),true);
        if(item.record.source.kind==='roofus')await nativeInvoice(c,job,item.record.source,true);
        const balances=await invoiceBalances(c,job,item);
        if(BigInt(cmd.amountCents)>BigInt(balances[cmd.payerIndex]!.availableCents))return fileConflict('Other disputes already use part of this payer’s outstanding balance.');
        await verifyNewEvidence(c,now,job,cmd.evidence);invoiceReview=item.review.event;
      }
      const event=makeEntry(disputeTable,now,job,prior,cmd.action,data,eventId);disputeTransition(event,prior);
      await appendEntry(c,disputeTable,now,event,key,digest,invoiceReview);return {event,replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
export async function disputePreservation(c:PoolClient,branches:readonly string[]){
  const invoiceEvents:V[]=[],disputeEvents:V[]=[],promiseEvents:V[]=[];
  for(const table of [invoiceTable,disputeTable,promiseTable] as const){
    const {rows}=await c.query('SELECT r.record_id,j.id,j.tenant_id,j.entity_id,j.branch_id,j.customer_id FROM '+table+
      ' r JOIN roof_ops.job j ON (r.tenant_id,r.entity_id,r.job_id)=(j.tenant_id,j.entity_id,j.id) WHERE r.revision=1 AND r.branch_id=ANY($1::uuid[]) ORDER BY r.record_id',[branches]);
    for(const r of rows){
      const job={id:r.id,tenantId:r.tenant_id,entityId:r.entity_id,branchId:r.branch_id,customerId:r.customer_id};
      if(table===invoiceTable)invoiceEvents.push(...(await invoiceHistory(c,job,r.record_id)).receipts);
      else if(table===disputeTable)disputeEvents.push(...(await disputeHistory(c,job,r.record_id)).receipts);
      else promiseEvents.push(...(await promiseHistory(c,job,r.record_id)).receipts);
    }
  }
  return {...(invoiceEvents.length?{collectionInvoicePayerEvents:invoiceEvents}:{}),...(disputeEvents.length?{collectionDisputeEvents:disputeEvents}:{}),
    ...(promiseEvents.length?{collectionPromiseEvents:promiseEvents}:{})};
}
