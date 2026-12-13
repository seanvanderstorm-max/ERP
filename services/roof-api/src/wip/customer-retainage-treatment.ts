import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,baseAt,baseTable,evidence,headPin,id,positive,sha,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {actualBilling} from './billing-sources.js';
import {billingHistory,billingPin,billingVisible} from './billing-reconciliation.js';
import {contractBasePin,factVisibility,workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {accountingCutoff} from './policy-assignments.js';
import {signedJobAccess} from './signed-job-base.js';

export const treatmentTable='roof_ops.wip_customer_retainage_treatment_event';
export const treatmentPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/billings/'+e.cutoff+'/retainage/revisions/'+e.revision});
function input(p:V,cutoff:string):V{
  exact(p,['action','expectedRevision','expectedSha256','billingRevision','billingSha256','baseRevision','baseSha256','treatment','locator','wording','certificate','reason']);
  const head=headPin(p);
  if(p.action!=='record_retainage_treatment'||!positive(p.billingRevision)||!sha(p.billingSha256)||!positive(p.baseRevision)||!sha(p.baseSha256)||
    !['included_in_gross','no_retainage','not_stated'].includes(p.treatment)||!head.expectedRevision&&p.reason!==null)return bad('Select the exact signed contract and billing edition and describe their retainage treatment.');
  let certificate=null;
  if(p.certificate!==null){
    const v=p.certificate;exact(v,['reference','date','heldCents','evidence']);const date=sourceDay(v.date);
    if(date>cutoff||typeof v.heldCents!=='string'||!/^(0|-?[1-9]\d{0,14})$/.test(v.heldCents))return bad('Enter the signed whole cents actually held on a certificate dated through the cutoff.');
    certificate={reference:wording(v.reference,200,'the certificate reference'),date,heldCents:v.heldCents,evidence:evidence(v.evidence)};
  }
  return {action:p.action,...head,billingRevision:p.billingRevision,billingSha256:p.billingSha256,baseRevision:p.baseRevision,baseSha256:p.baseSha256,
    treatment:p.treatment,locator:wording(p.locator,200,'the signed contract section checked'),wording:sourceParagraph(p.wording,4000,'the signed terms or where they were checked'),certificate,
    reason:head.expectedRevision?wording(p.reason,500,'the changed source or treatment'):null};
}
function calculate(totals:V,cmd:V){
  const held=BigInt(totals.retainedIncludedCents),gross=BigInt(totals.grossBilledCents);
  const difference=cmd.certificate?held-BigInt(cmd.certificate.heldCents):null,exceptions:string[]=[];
  if(cmd.treatment==='not_stated')exceptions.push('contract_silent');
  if(cmd.treatment==='no_retainage'&&held!==0n)exceptions.push('contract_disallows_hold');
  if(difference!==null&&difference!==0n)exceptions.push('certificate_difference');
  return {amounts:{grossBilledCents:String(gross),retainedIncludedCents:String(held),billedExcludingRetainageCents:String(gross-held),
    retainageAddedCents:'0',certificateDifferenceCents:difference===null?null:String(difference)},exceptions};
}
function terms(p:V){return {treatment:p.treatment,locator:p.locator,wording:p.wording,certificate:p.certificate};}
export type TreatmentReceipt={event:V;privateProof:boolean;requestKey:string;requestSha256:string};
export const treatmentVisible=(now:RequestContext,r:TreatmentReceipt)=>!r.privateProof||now.grants.includes('documents:read');
export async function currentBillingEdition(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  const r=(await billingHistory(c,job,cutoff)).at(-1)??null;
  if(!r||!billingVisible(now,r))return {record:null,current:false};
  const a=await actualBilling(c,now,job,cutoff);
  return {record:r,current:!a.restricted&&proposalHash(a.groups)===proposalHash(r.event.items)};
}
async function sourceBasis(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  const row=(await c.query('SELECT revision FROM '+baseTable+" WHERE job_id=$1 AND status='verified' AND event->>'signedDate'<=$2 ORDER BY revision DESC LIMIT 1",[job.id,cutoff])).rows[0];
  const base=row?await baseAt(c,job.id,row.revision):null,bill=await currentBillingEdition(c,now,job,cutoff);
  if(base&&(base.jobId!==job.id||base.customerId!==job.customerId||base.branchId!==job.branchId))return workpaperCorrupt();
  return {base:base&&factVisibility(now,base)?base:null,bill:bill.record,current:bill.current};
}
export async function treatmentHistory(c:PoolClient,job:V,cutoff:string,through?:number){
  const {rows}=await c.query('SELECT *,cutoff::text AS day FROM '+treatmentTable+' WHERE job_id=$1 AND cutoff=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null]);
  const result:TreatmentReceipt[]=[];
  for(const r of rows){
    const e=r.event,prior=result.at(-1)?.event;
    if(!e||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||e.customerId!==job.customerId||r.customer_id!==job.customerId||
      e.cutoff!==cutoff||r.day!==cutoff||e.actor!==r.actor||e.revision!==r.revision||e.revision!==(prior?.revision??0)+1||e.previousSha256!==r.previous_sha256||
      e.previousSha256!==(prior?.sha256??null)||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||(e.certificate?.evidence.versionId??null)!==r.document_version_id)return workpaperCorrupt();
    const base=await baseAt(c,job.id,r.base_revision),bill=(await billingHistory(c,job,cutoff,r.billing_revision)).at(-1);
    if(!base||base.status!=='verified'||base.jobId!==job.id||base.branchId!==job.branchId||base.customerId!==job.customerId||base.signedDate>cutoff||base.sha256!==r.base_sha256||
      proposalHash(contractBasePin(base))!==proposalHash(e.base)||!bill||bill.event.sha256!==r.billing_sha256||proposalHash(billingPin(bill.event))!==proposalHash(e.billing))return workpaperCorrupt();
    const cmd=input({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,billingRevision:r.billing_revision,billingSha256:r.billing_sha256,baseRevision:r.base_revision,
      baseSha256:r.base_sha256,...terms(e),reason:e.reason},cutoff),v=calculate(bill.event.totals,cmd);
    if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256||proposalHash(v.amounts)!==proposalHash(e.amounts)||proposalHash(v.exceptions)!==proposalHash(e.exceptions))return workpaperCorrupt();
    if(e.certificate)await verifyPrivateEvidence(c,job.id,e.certificate.evidence,false);
    result.push({event:{...e,sha256:r.event_sha256},privateProof:base.evidence.kind==='job_document'||bill.privateProof||e.certificate?.evidence.kind==='job_document',requestKey:r.request_key,requestSha256:r.request_sha256});
  }return result;
}
export async function treatmentPreservation(c:PoolClient,now:RequestContext){
  if(!['jobs:read','contracts:read','finance:read'].every(g=>now.grants.includes(g)))return [];
  const list=(await c.query('SELECT DISTINCT x.job_id,x.cutoff::text AS day,j.branch_id,j.customer_id FROM '+treatmentTable+' x JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id)=(x.tenant_id,x.entity_id,x.job_id,x.branch_id,x.customer_id) WHERE x.branch_id=ANY($1::uuid[]) ORDER BY job_id,day',[now.branchIds])).rows;
  const out:V[]=[];for(const j of list)for(const r of await treatmentHistory(c,{id:j.job_id,branchId:j.branch_id,customerId:j.customer_id},j.day))
    out.push(treatmentVisible(now,r)?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:{id:r.event.id,jobId:j.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});
  return out;
}
export function registerCustomerRetainageTreatment(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const T='/v1/jobs/:jobId/wip-workpaper/billings/:cutoff/retainage',opts={preHandler:guard};
  for(const suffix of ['','/revisions/:revision'])app.get(T+suffix,opts,async(req,reply)=>{
    const p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),rev=p.revision===undefined?undefined:workpaperRevision(p.revision),ctx=context(req);exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const h=await treatmentHistory(c,job,cutoff,rev),last=h.at(-1),hidden=!!last&&!treatmentVisible(now,last);
      if(rev!==undefined){if(last?.event.revision!==rev)return workpaperMissing();if(hidden)requireGrant(now,'documents:read',job.branchId);return {event:last.event};}
      const basis=await sourceBasis(c,now,job,cutoff),e=last?.event;
      return {jobId,cutoff,revision:e?.revision??0,sha256:e?.sha256??null,latest:!hidden?e??null:null,latestRestricted:hidden,latestSummary:hidden?{revision:e!.revision,sha256:e!.sha256,restricted:true}:null,
        base:basis.base?contractBasePin(basis.base):null,billing:basis.bill?billingPin(basis.bill.event):null,totals:basis.bill?.event.totals??null,
        sourceCurrent:!!e&&!hidden&&basis.current&&basis.base?.sha256===e.base.sha256&&basis.bill?.event.sha256===e.billing.sha256,
        canSave:!!basis.base&&basis.current&&!hidden&&job.state!=='archived'&&now.grants.includes('finance:write'),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(T,opts,async(req,reply)=>{
    exact(req.query as V,[]);const p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),ctx=context(req),cmd=input(req.body as V,cutoff),key=requestKey(req),hash=proposalHash({jobId,cutoff,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);for(const g of ['finance:read','finance:write'])requireGrant(now,g,job.branchId);
      const h=await treatmentHistory(c,job,cutoff),head=h.at(-1),used=(await c.query('SELECT id,request_sha256 FROM '+treatmentTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){if(used.request_sha256!==hash)return workpaperConflict('This request key belongs to a different retainage statement.');
        const r=h.find(i=>i.event.id===used.id)??workpaperCorrupt();if(!treatmentVisible(now,r))requireGrant(now,'documents:read',job.branchId);return {event:r.event,replayed:true};}
      const b=await sourceBasis(c,now,job,cutoff);
      if(job.state==='archived'||!b.current||!b.bill||!b.base||b.bill.event.revision!==cmd.billingRevision||b.bill.event.sha256!==cmd.billingSha256||
        b.base.revision!==cmd.baseRevision||b.base.sha256!==cmd.baseSha256||(head?.event.revision??0)!==cmd.expectedRevision||(head?.event.sha256??null)!==cmd.expectedSha256)
        return workpaperConflict('Refresh the dated signed contract and reconcile the current actual billing lines before saving.');
      if(head&&!treatmentVisible(now,head))requireGrant(now,'documents:read',job.branchId);
      if(head&&head.event.base.sha256===b.base.sha256&&head.event.billing.sha256===b.bill.event.sha256&&proposalHash(terms(cmd))===proposalHash(terms(head.event)))return workpaperConflict('Change the signed terms, certificate or billing edition before recording a successor.');
      if(cmd.certificate){if(cmd.certificate.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,job.id,cmd.certificate.evidence,true);}
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,createdAt:new Date().toISOString(),
        action:cmd.action,base:contractBasePin(b.base),billing:billingPin(b.bill.event),...terms(cmd),reason:cmd.reason,...calculate(b.bill.event.totals,cmd),financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+treatmentTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,document_version_id,base_revision,base_sha256,billing_revision,billing_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)',
        [now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,head?.event.revision??null,e.previousSha256,now.subject,cmd.certificate?.evidence.versionId??null,b.base.revision,b.base.sha256,b.bill.event.revision,b.bill.event.sha256,e,sha256,key,hash]);
      return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
