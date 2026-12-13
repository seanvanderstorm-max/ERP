import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,evidence,headPin,id,sha,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {actualBilling,billingGroups,billingProof,billingSourceHistory} from './billing-sources.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {nativeWipBillingLines} from './native-billing-lines.js';
import {accountingCutoff} from './policy-assignments.js';
import {signedJobAccess} from './signed-job-base.js';

export const billingTable='roof_ops.wip_billing_reconciliation_event';
export const billingPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/billings/'+e.cutoff+'/revisions/'+e.revision});
function parse(p:V):V{
  exact(p,['action','expectedRevision','expectedSha256','previewSha256','sourceReference','evidence','reason']);const head=headPin(p);
  if(p.action!=='save_billing_reconciliation'||!sha(p.previewSha256)||!head.expectedRevision&&p.reason!==null)return bad('Choose the dated billing reconciliation and identify the actual books reviewed.');
  return {action:p.action,...head,previewSha256:p.previewSha256,sourceReference:wording(p.sourceReference,200,'the dated billing report'),evidence:evidence(p.evidence),reason:head.expectedRevision?wording(p.reason,500,'the reconciliation change reason'):null};
}
function sumBilling(items:V[]){
  let invoice=0n,credit=0n,reversal=0n,retained=0n,tax=0n;
  for(const g of items){const s=g.source,amount=BigInt(s.grossCents);if(s.kind==='invoice')invoice+=amount;else if(s.kind==='credit')credit+=amount;else reversal+=amount;retained+=BigInt(s.retainedCents);tax+=BigInt(s.taxCents);}
  const gross=invoice+credit+reversal;return {invoiceGrossCents:String(invoice),creditGrossCents:String(credit),reversalGrossCents:String(reversal),grossBilledCents:String(gross),
    retainedIncludedCents:String(retained),taxCents:String(tax),netDueBeforePaymentsCents:String(gross-retained+tax)};
}
function preview(job:V,cutoff:string,groups:V[],scope:V,restricted:boolean){
  const conflicts=groups.some(g=>g.status!=='available'),totals=conflicts||restricted?null:sumBilling(groups);
  const data={jobId:job.id,cutoff,scope,conflicts,complete:!conflicts&&!restricted,totals};return {...data,sha256:proposalHash({...data,items:groups})};
}
export type BillingReceipt={event:V;privateProof:boolean;requestKey:string;requestSha256:string};
export const billingVisible=(now:RequestContext,r:BillingReceipt)=>!r.privateProof||now.grants.includes('documents:read');
export async function billingHistory(c:PoolClient,job:V,cutoff:string,through?:number){
  const rows=(await c.query('SELECT *,cutoff::text AS day FROM '+billingTable+' WHERE job_id=$1 AND cutoff=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null])).rows;
  const records:BillingReceipt[]=[],proofs=new Map<string,Awaited<ReturnType<typeof billingProof>>>();
  for(const r of rows){
    const e=r.event,prior=records.at(-1)?.event;
    if(!e||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||e.customerId!==job.customerId||r.customer_id!==job.customerId||
      e.cutoff!==cutoff||r.day!==cutoff||e.revision!==r.revision||e.revision!==(prior?.revision??0)+1||e.previousSha256!==r.previous_sha256||e.previousSha256!==(prior?.sha256??null)||
      e.actor!==r.actor||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||(e.evidence.versionId??null)!==r.document_version_id||!['available','restricted'].includes(e.scope?.external))return workpaperCorrupt();
    const all=[];let privateProof=e.evidence.kind==='job_document';
    for(const g of e.items)for(const s of g.reports){let checked=proofs.get(s.sha256);if(!checked){const record=(await billingSourceHistory(c,job,s.sourceId,s.revision)).at(-1)?.event;
      if(!record||record.sha256!==s.sha256||record.status!=='verified')return workpaperCorrupt();checked=await billingProof(c,job,record);proofs.set(s.sha256,checked);}
      if(proposalHash(checked.source)!==proposalHash(s)||s.billingDate>cutoff)return workpaperCorrupt();all.push(checked);privateProof||=checked.privateProof;
    }
    const groups=billingGroups(all).groups,p=preview(job,cutoff,groups,e.scope,false);if(!p.complete||proposalHash(groups)!==proposalHash(e.items)||p.sha256!==e.previewSha256||proposalHash(p.totals)!==proposalHash(e.totals))return workpaperCorrupt();
    const cmd=parse({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,previewSha256:p.sha256,sourceReference:e.sourceReference,evidence:e.evidence,reason:e.reason});
    if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256)return workpaperCorrupt();await verifyPrivateEvidence(c,job.id,e.evidence,false);
    records.push({event:{...e,sha256:r.event_sha256},privateProof,requestKey:r.request_key,requestSha256:r.request_sha256});
  }return records;
}
export async function billingPreservation(c:PoolClient,now:RequestContext){
  if(!['jobs:read','contracts:read','finance:read'].every(g=>now.grants.includes(g)))return [];
  const list=(await c.query('SELECT DISTINCT a.job_id,a.cutoff::text AS day,j.branch_id,j.customer_id FROM '+billingTable+
    ' a JOIN roof_ops.job j ON (a.tenant_id,a.entity_id,a.job_id,a.branch_id,a.customer_id)=(j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id) WHERE a.branch_id=ANY($1::uuid[]) ORDER BY job_id,day',[now.branchIds])).rows;
  const out:V[]=[];for(const j of list)for(const r of await billingHistory(c,{id:j.job_id,branchId:j.branch_id,customerId:j.customer_id},j.day))out.push(billingVisible(now,r)?r:{id:r.event.id,jobId:j.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});return out;
}
export function registerWipBillings(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const B='/v1/jobs/:jobId/wip-workpaper/billings/:cutoff',opts={preHandler:guard};
  for(const suffix of ['','/sources','/native-context','/revisions/:revision'])app.get(B+suffix,opts,async(req,reply)=>{
    const p=req.params as V,q=req.query as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),ctx=context(req);exact(q,suffix==='/sources'?['afterKey','limit']:[],[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      if(suffix==='/native-context')return {...await nativeWipBillingLines(c,now,job,cutoff),financialEffect:'none'};
      const rev=p.revision===undefined?undefined:workpaperRevision(p.revision),h=await billingHistory(c,job,cutoff,rev),last=h.at(-1),visible=!!last&&billingVisible(now,last);
      if(rev!==undefined){if(last?.event.revision!==rev)return workpaperMissing();return visible?{event:last.event}:{event:null,restricted:true};}
      const a=await actualBilling(c,now,job,cutoff);
      if(suffix==='/sources'){if(q.afterKey!==undefined&&!sha(q.afterKey))return bad('Use the next billing source cursor.');const limit=pageLimit(q.limit),after=a.groups.filter(g=>q.afterKey===undefined||g.key>q.afterKey),items=after.slice(0,limit);
        return {items,nextAfterKey:after.length>limit?items.at(-1)!.key:null,scope:a.scope,financialEffect:'none'};}
      const pr=preview(job,cutoff,a.groups,a.scope,a.restricted);
      return {jobId,cutoff,revision:last?.event.revision??0,sha256:last?.event.sha256??null,latest:visible?last!.event:null,latestRestricted:!!last&&!visible,latestSummary:visible?{...billingPin(last!.event),totals:last!.event.totals}:null,
        preview:pr,sourceCurrent:!!last&&pr.complete&&pr.sha256===last.event.previewSha256,canSave:pr.complete&&(!last||visible)&&job.state!=='archived'&&now.grants.includes('finance:write'),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(B,opts,async(req,reply)=>{
    const p=req.params as V,ctx=context(req),jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),cmd=parse(req.body as V),key=requestKey(req),hash=proposalHash({jobId,cutoff,...cmd});exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);for(const g of ['finance:read','finance:write'])requireGrant(now,g,job.branchId);
      const h=await billingHistory(c,job,cutoff),last=h.at(-1),used=(await c.query('SELECT id,request_sha256 FROM '+billingTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){if(used.request_sha256!==hash)return workpaperConflict('This request key belongs to a different billing reconciliation.');const r=h.find(i=>i.event.id===used.id)??workpaperCorrupt();return billingVisible(now,r)?{event:r.event,replayed:true}:{event:null,restricted:true,replayed:true};}
      const a=await actualBilling(c,now,job,cutoff),pr=preview(job,cutoff,a.groups,a.scope,a.restricted);
      if(last&&!billingVisible(now,last)||job.state==='archived'||!pr.complete||pr.sha256!==cmd.previewSha256||cmd.expectedRevision!==(last?.event.revision??0)||cmd.expectedSha256!==(last?.event.sha256??null))
        return workpaperConflict('Refresh the cutoff, review its posted billing sources and resolve missing access or conflicting amounts.');
      if(last&&last.event.previewSha256===pr.sha256&&last.event.sourceReference===cmd.sourceReference&&proposalHash(last.event.evidence)===proposalHash(cmd.evidence))
        return workpaperConflict('Change the billing sources or corroborating cutoff evidence before saving another edition.');
      if(cmd.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,jobId,cmd.evidence,true);
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,createdAt:new Date().toISOString(),
        action:cmd.action,items:a.groups,totals:pr.totals,scope:pr.scope,previewSha256:pr.sha256,evidence:cmd.evidence,sourceReference:cmd.sourceReference,reason:cmd.reason,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+billingTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,document_version_id,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,last?.event.revision??null,e.previousSha256,now.subject,
          cmd.evidence.versionId??null,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
