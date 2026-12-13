import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {arLines} from '../ar-shadow/packet.js';
import {billingMember} from '../billing/service.js';
import {billingCalculation} from '../billing/calculation.js';
import {acceptedVersion} from '../cash/payer-split.js';
import {id,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperCorrupt,workpaperMissing} from './contract-facts.js';
import {accountingCutoff} from './policy-assignments.js';
import {signedJobAccess} from './signed-job-base.js';

const equal=(a:unknown,b:unknown)=>proposalHash(a)===proposalHash(b);
const path=(job:V)=>'/v1/jobs/'+job.id+'/wip-workpaper/native-billing-lines';

async function preparation(c:PoolClient,job:V,row:V){
  const kind=row.snapshot.kind,pin={id:row.record_id,versionId:row.id,sha256:row.snapshot_sha256};
  const s=await acceptedVersion(c,{tenantId:job.tenantId,entityId:job.entityId},kind,pin),p=s.packet,d=s.data;
  if(!['invoice','credit'].includes(kind)||p.job.id!==job.id||p.job.branchId!==job.branchId||p.customer.id!==job.customerId||
    p.currency!=='USD'||p.bookAuthority!=='quickbooks'||p.externalRelease!==false||p.postingAuthorized!==false||
    !s.reviewedBy||s.reviewedBy===s.preparedBy||s.reviewedBy!==row.actor||p.inputSha256!==proposalHash(d)||
    !p.calculation.ready||!equal(billingCalculation(kind,d,p),p.calculation))return workpaperCorrupt();
  if(kind==='credit'){
    const original=await acceptedVersion(c,{tenantId:job.tenantId,entityId:job.entityId},'invoice',p.invoice);
    if(p.invoice.id!==d.invoiceId||p.invoice.versionId!==d.invoiceVersionId||original.packet.job.id!==job.id||
      original.packet.contract.id!==p.contract.id||original.packet.customer.id!==job.customerId)return workpaperCorrupt();
  }
  const documents:V[]=[];
  for(const doc of p.documents){
    if(doc.jobId!==job.id)continue;
    await verifyPrivateEvidence(c,job.id,{...doc,kind:'job_document'},false);
    documents.push({jobId:job.id,documentId:doc.documentId,versionId:doc.versionId,sha256:doc.sha256});
  }
  const sign=kind==='credit'?-1n:1n;
  const lines:V[]=d.lines.map((l:V)=>({sourceKind:kind,sourceSystem:'RoofUs',provenance:'accepted_preparation',sourceId:pin.id,versionId:pin.versionId,
    sha256:pin.sha256,revision:row.number,jobId:job.id,customerId:job.customerId,contractId:p.contract.id,reference:d.reference,lineKey:l.milestoneKey,
    grossCents:String(sign*BigInt(l.baseCents)),taxCents:String(sign*BigInt(l.taxCents)),retainedCents:p.policyData.retentionTreatment==='none'?'0':null,
    accountingDate:d.accountingDate,documentDate:d.documentDate,originalInvoice:kind==='credit'?p.invoice:null,documents,eligibleForGrossBilling:false,
    apiPath:path(job)+'/preparations/'+pin.versionId,reviewedBy:s.reviewedBy,reviewedAt:row.created_at.toISOString()}));
  return {s,lines};
}

async function checkedJournal(c:PoolClient,job:V,j:V,source:Awaited<ReturnType<typeof preparation>>){
  const p=j.payload,v=(await c.query("SELECT * FROM roof_ops.ar_shadow_version WHERE record_id=$1 AND action='post'",[j.request_id])).rows;
  if(v.length!==1)return workpaperCorrupt();
  const posted=v[0],s=posted.snapshot;
  const expected={...s.packet,requestId:s.id,acceptedRevision:s.effectiveRevision,preparedBy:s.preparedBy,reviewedBy:s.reviewedBy,postedBy:posted.actor,postingReason:posted.reason};
  if(proposalHash(s)!==posted.snapshot_sha256||s.state!=='posted'||s.id!==j.request_id||s.kind!==j.kind||!equal(expected,p)||proposalHash(p)!==j.sha256||
    p.purpose!=='synthetic_customer_ar'||p.externalRelease!==false||p.job.id!==job.id||p.job.branchId!==job.branchId||p.customer.id!==job.customerId||
    p.source.id!==j.source_id||p.source.versionId!==j.source_version_id||p.source.sha256!==source.lines[0]?.sha256||
    p.sourceKind!==source.s.kind||p.contract.id!==source.s.packet.contract.id||s.data.targetJournalId!==j.target_id)return workpaperCorrupt();
  const reverse=j.kind==='reversal',rows=arLines(source.s);
  if(!equal(p.rows,reverse?rows.map(r=>({...r,debitCents:r.creditCents,creditCents:r.debitCents})):rows))return workpaperCorrupt();
  if(j.target_id){
    const target=(await c.query('SELECT * FROM roof_ops.ar_shadow_journal WHERE id=$1',[j.target_id])).rows[0];
    if(!target||target.kind==='reversal'||target.source_id!==j.source_id||target.id!==p.target.id||target.sha256!==p.target.sha256||
      proposalHash(target.payload)!==target.sha256||(reverse?target.source_version_id!==j.source_version_id:target.source_version_id===j.source_version_id))return workpaperCorrupt();
  }
  return source.lines.map(l=>({...l,provenance:'synthetic_ar_shadow',journalId:j.id,journalKind:j.kind,journalSha256:j.sha256,targetJournalId:j.target_id,
    grossCents:reverse?String(-BigInt(l.grossCents)):l.grossCents,taxCents:reverse?String(-BigInt(l.taxCents)):l.taxCents,
    accountingDate:p.accountingDate,apiPath:path(job)+'/shadow/'+j.id}));
}
async function exactPreparation(c:PoolClient,job:V,versionId:string){
  const r=(await c.query("SELECT * FROM roof_ops.billing_version WHERE id=$1 AND action='accept' AND snapshot->>'kind' IN ('invoice','credit') AND snapshot#>>'{packet,job,id}'=$2 AND snapshot#>>'{packet,job,branchId}'=$3 AND snapshot#>>'{packet,customer,id}'=$4",[versionId,job.id,job.branchId,job.customerId])).rows[0];
  if(!r)return workpaperMissing();return preparation(c,job,r);
}
export async function nativeWipBillingLines(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  const preparations:V[]=[],shadowEvents:V[]=[];
  requireGrant(now,'finance:read',job.branchId);
  try{now=await billingMember(c,now,'billing:read',false);}catch(e){
    if(e instanceof ApiError&&e.status===403)return {scope:'restricted',shadowScope:'restricted',preparations,shadowEvents};throw e;
  }
  const rows=(await c.query(`SELECT * FROM (SELECT DISTINCT ON(record_id) * FROM roof_ops.billing_version WHERE action='accept'
    AND snapshot->>'kind' IN ('invoice','credit') AND snapshot#>>'{packet,job,id}'=$1 AND snapshot#>>'{packet,job,branchId}'=$2
    AND snapshot#>>'{packet,customer,id}'=$3 AND created_at<(($4::date+1)::timestamp AT TIME ZONE 'America/Chicago')
    ORDER BY record_id,number DESC) selected WHERE snapshot#>>'{data,accountingDate}'<=$4::text ORDER BY record_id`,[job.id,job.branchId,job.customerId,cutoff])).rows;
  const cache=new Map<string,Awaited<ReturnType<typeof preparation>>>();
  for(const row of rows){const result=await preparation(c,job,row);cache.set(row.id,result);preparations.push(...result.lines);}
  if(!now.grants.includes('ar-shadow:read'))return {scope:'available',shadowScope:'restricted',preparations,shadowEvents};
  const journals=(await c.query(`SELECT * FROM roof_ops.ar_shadow_journal WHERE payload#>>'{job,id}'=$1 AND payload#>>'{job,branchId}'=$2 AND payload#>>'{customer,id}'=$3
    AND payload->>'accountingDate'<=$4::text AND created_at<(($4::date+1)::timestamp AT TIME ZONE 'America/Chicago') ORDER BY created_at,id`,[job.id,job.branchId,job.customerId,cutoff])).rows;
  for(const j of journals){
    const source=cache.get(j.source_version_id)??await exactPreparation(c,job,j.source_version_id);
    cache.set(j.source_version_id,source);shadowEvents.push(...await checkedJournal(c,job,j,source));
  }
  return {scope:'available',shadowScope:'available',preparations,shadowEvents};
}
export function registerNativeWipBillingLines(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const route='/v1/jobs/:jobId/wip-workpaper/native-billing-lines';
  for(const suffix of ['/:cutoff','/preparations/:id','/shadow/:id'])app.get(route+suffix,{preHandler:guard},async(req,reply)=>{
    const p=req.params as V;exact(req.query as V,[]);
    const data=await withScope(pool,context(req),async c=>{
      const {now,job}=await signedJobAccess(c,context(req),id(p.jobId));
      if(p.cutoff){const result=await nativeWipBillingLines(c,now,job,accountingCutoff(p.cutoff));
        if(result.scope==='restricted')throw new ApiError('FORBIDDEN',403,'Current billing access is required.');return result;}
      const member=await billingMember(c,now,'billing:read',false),pin=id(p.id);
      if(suffix==='/preparations/:id')return {lines:(await exactPreparation(c,job,pin)).lines};
      requireGrant(member,'ar-shadow:read',job.branchId);
      const j=(await c.query("SELECT * FROM roof_ops.ar_shadow_journal WHERE id=$1 AND payload#>>'{job,id}'=$2 AND payload#>>'{job,branchId}'=$3 AND payload#>>'{customer,id}'=$4",[pin,job.id,job.branchId,job.customerId])).rows[0];
      if(!j)return workpaperMissing();return {lines:await checkedJournal(c,job,j,await exactPreparation(c,job,j.source_version_id))};
    },true);return reply.header('Cache-Control','private, no-store').send(data);
  });
}
