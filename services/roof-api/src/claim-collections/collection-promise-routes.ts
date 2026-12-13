import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,id,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {appendEntry,assertJournalHead,collectionJobAccess,disputeTable,journalPage,makeEntry,pageLimit,promiseTable,replayId,requestDigest,verifyNewEvidence} from './collection-job-journal.js';
import {invoiceHistory,invoiceSourceCurrent} from './collection-invoice-payers.js';
import {disputeHistory} from './collection-payer-disputes.js';
import {promiseCapacity,promiseHistory,promiseInput,promisePayerIndex,promiseRecordFacts,promiseTransition,revisedPromiseFacts,revisionCapacity} from './collection-promises.js';
import {fileConflict,fileCorrupt} from './depreciation-errors.js';
import {fulfillmentView,isPromiseMatch,promiseCandidates,promiseMatchFacts} from './promise-fulfillment.js';
import {applicationCapacity,readCollectionApplication,writeReservation} from './collection-application-capacity.js';
import {requireAccountingSources} from './collection-application-routes.js';
import {asOfOptions,cutoffEvent,promiseAsOf,promiseAsOfPage} from './promise-as-of.js';

function queryIndex(q:V){if(typeof q.payerIndex!=='string'||!/^\d{1,2}$/.test(q.payerIndex))return bad('Select the invoice payer.');return promisePayerIndex(Number(q.payerIndex));}
export function registerCollectionPromises(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const P='/v1/jobs/:jobId/collection-promises',opts={preHandler:guard};
  for(const detail of [false,true])app.get(P+(detail?'/:promiseId':'')+'/as-of',opts,async(request,reply)=>{
    const q=request.query as V,params=request.params as V,ctx=context(request);
    exact(q,detail?['asOfDate','basis','throughRevision','throughSha256']:['asOfDate','basis','status','afterId','limit'],[]);
    const {asOfDate,basis}=asOfOptions(q);
    const result=await withScope(pool,ctx,async c=>{
      const {job}=await collectionJobAccess(c,ctx,id(params.jobId));
      if(detail){const {events}=await promiseHistory(c,job,id(params.promiseId));return promiseAsOf(events,asOfDate,basis,cutoffEvent(events,q));}
      return promiseAsOfPage(c,job,asOfDate,basis,q.status??'overdue',q.afterId===undefined?null:id(q.afterId),pageLimit(q.limit));
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.get(P+'/:promiseId/receipt-candidates',opts,async(request,reply)=>{
    const q=request.query as V,params=request.params as V,ctx=context(request);exact(q,['kind','limit','after'],['kind']);
    const result=await withScope(pool,ctx,async c=>{
      const {job,now}=await collectionJobAccess(c,ctx,id(params.jobId));requireAccountingSources(now,job.branchId);
      const {promise}=await promiseHistory(c,job,id(params.promiseId));return promiseCandidates(c,job,promise,q.kind,q.after,pageLimit(q.limit));
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const suffix of ['','/:promiseId','/capacity','/eligible-disputes'])app.get(P+suffix,opts,async(request,reply)=>{
    const q=request.query as V,params=request.params as V,ctx=context(request),capacity=suffix==='/capacity',eligible=suffix==='/eligible-disputes';
    const keys=capacity?['invoiceSourceId','payerIndex','disputeId']:eligible?['invoiceSourceId','payerIndex','limit','afterId']:params.promiseId?[]:['afterId','limit'];
    exact(q,keys,capacity||eligible?['invoiceSourceId','payerIndex']:[]);
    const after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit);
    const result=await withScope(pool,ctx,async c=>{
      const {job,now,writable}=await collectionJobAccess(c,ctx,id(params.jobId));
      if(capacity||eligible){
        const {item}=await invoiceHistory(c,job,id(q.invoiceSourceId)),payerIndex=queryIndex(q);
        if(!item.record.portions[payerIndex])return fileConflict('Select a payer listed on this invoice.');
        if(eligible){
          if(item.review?.action!=='verify')return {items:[],nextAfterId:null};
          const open:V[]=[],batch=Math.max(25,limit+1);let cursor=after;
          while(open.length<=limit){
            const {rows}=await c.query('SELECT r.record_id FROM '+disputeTable+
              " r WHERE r.job_id=$1 AND r.invoice_review_id=$2 AND r.action='open' AND (r.event#>>'{data,payer,payerIndex}')::int=$3 AND ($4::uuid IS NULL OR r.record_id>$4) "+
              'AND NOT EXISTS(SELECT 1 FROM '+disputeTable+" v WHERE v.record_id=r.record_id AND v.action='void') ORDER BY r.record_id LIMIT $5",[job.id,item.review.event.id,payerIndex,cursor,batch]);
            for(const r of rows){const {dispute}=await disputeHistory(c,job,r.record_id,item);if(dispute.status==='open')open.push(dispute);}
            if(rows.length<batch)break;cursor=rows[rows.length-1]!.record_id;
          }
          const items=open.slice(0,limit);return {items,nextAfterId:open.length>limit?items.at(-1)!.disputeId:null};
        }
        const dispute=q.disputeId===undefined?null:(await disputeHistory(c,job,id(q.disputeId))).dispute;
        const balance=await promiseCapacity(c,job,item,payerIndex,dispute);
        return {...balance,canRecord:writable&&item.status==='verified'&&await invoiceSourceCurrent(c,job,item)&&BigInt(balance.availableCents)>0n&&
          (!dispute||dispute.status==='open'&&BigInt(balance.dispute!.availableCents)>0n)};
      }
      if(params.promiseId){
        const {promise,events}=await promiseHistory(c,job,id(params.promiseId)),active=writable&&promise.status==='active';
        const fulfillment=fulfillmentView(promise),canBrowseReceiptSources=now.grants.includes('cash:read');
        const {asOfDate}=asOfOptions({}),{report}=promiseAsOf(events,asOfDate,'source_dates');
        return {promise,events,fulfillment,canManage:active,canVoid:active&&fulfillment.matchedCents==='0',canRevise:active,revisionCapacity:await revisionCapacity(c,job,promise),
          today:{asOfDate,status:report.status,overdueDays:report.overdueDays},canBrowseReceiptSources,canMatchReceipt:active&&canBrowseReceiptSources&&BigInt(fulfillment.remainingCents)>0n,
          canVoidMatch:writable&&canBrowseReceiptSources&&fulfillment.items.some(m=>m.status==='recorded')};
      }
      const page=await journalPage(c,promiseTable,job,after,limit),items:V[]=[];
      for(const recordId of page.ids)items.push((await promiseHistory(c,job,recordId)).promise);
      return {items,nextAfterId:page.nextAfterId,canRecord:writable};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const suffix of ['','/:promiseId'])app.post(P+suffix,opts,async(request,reply)=>{
    exact(request.query as V,[]);const params=request.params as V,ctx=context(request),key=requestKey(request),recordId=params.promiseId?id(params.promiseId):null;
    const cmd=promiseInput(request.body as V,!recordId);
    const result=await withScope(pool,ctx,async c=>{
      const {job,now,writable}=await collectionJobAccess(c,ctx,id(params.jobId),true),digest=requestDigest(job,recordId,cmd),dup=await replayId(c,promiseTable,now,job,key,digest);
      if(isPromiseMatch(cmd.action))requireAccountingSources(now,job.branchId);
      if(dup){const e=(await promiseHistory(c,job,dup.record_id)).events.find(e=>e.id===dup.id);if(!e)return fileCorrupt();return {event:e,replayed:true};}
      if(!writable)return fileConflict('Archived jobs cannot accept new collection activity.');
      const prior=recordId?(await promiseHistory(c,job,recordId)).promise:null,eventId=randomUUID();
      let data:V,invoiceReview:V,disputePin:V|null;
      if(prior){
        assertJournalHead(cmd,prior);invoiceReview=prior.invoice.review;disputePin=prior.dispute?.event??null;
        if(isPromiseMatch(cmd.action)){
          const application=cmd.action==='match_promise_receipt'?await readCollectionApplication(c,job,cmd.source,true):undefined;
          data=promiseMatchFacts(cmd,prior,eventId,new Date().toISOString(),application);
          if(application){
            const cap=await applicationCapacity(c,job,application,prior.promiseId);
            if(cap.ambiguous||cap.sameTarget||BigInt(cmd.amountCents)>BigInt(cap.availableCents))return fileConflict('The application has a conflicting identity, an existing match, or insufficient unallocated cents.');
          }
        }else if(cmd.action==='revise'){
          data=revisedPromiseFacts(cmd,prior,new Date().toISOString());const cap=await revisionCapacity(c,job,prior);
          if(!cap||BigInt(cmd.promisedCents)>BigInt(cap.maximumCents)||BigInt(cmd.promisedCents)<BigInt(cap.minimumCents))return fileConflict('The revised amount exceeds the remaining payer or dispute capacity.');
          if(cmd.evidence)await verifyNewEvidence(c,now,job,cmd.evidence);
        }else data={reason:cmd.reason,sourceReference:cmd.sourceReference};
      }else{
        const {item}=await invoiceHistory(c,job,cmd.invoiceSourceId),dispute=cmd.disputeId?(await disputeHistory(c,job,cmd.disputeId)).dispute:null;
        data=promiseRecordFacts(cmd,item,dispute,eventId,new Date().toISOString(),true);
        if(!await invoiceSourceCurrent(c,job,item))return fileConflict('Choose the current accepted invoice version.');
        const cap=await promiseCapacity(c,job,item,cmd.payerIndex,dispute),amount=BigInt(cmd.promisedCents);
        if(amount>BigInt(cap.availableCents)||cap.dispute&&amount>BigInt(cap.dispute.availableCents))return fileConflict('Other promises already cover this payer or dispute balance.');
        if(cmd.evidence)await verifyNewEvidence(c,now,job,cmd.evidence);invoiceReview=data.invoice.review;disputePin=data.dispute?.event??null;
      }
      const event=makeEntry(promiseTable,now,job,prior,cmd.action,data,eventId);promiseTransition(event,prior);
      await appendEntry(c,promiseTable,now,event,key,digest,invoiceReview,disputePin);
      if(isPromiseMatch(cmd.action))await writeReservation(c,now,job,event);return {event,replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
