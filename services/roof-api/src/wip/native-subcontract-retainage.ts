import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {id,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {withScope} from '../db/scope.js';
import {disbursementCalculation} from '../disbursements/calculation.js';
import {disbursementMember} from '../disbursements/service.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {payableCalculation} from '../payables/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperCorrupt,workpaperMissing} from './contract-facts.js';
import {accountingCutoff} from './policy-assignments.js';
import {signedJobAccess} from './signed-job-base.js';

const equal=(a:unknown,b:unknown)=>proposalHash(a)===proposalHash(b);
const root=(job:V)=>'/v1/jobs/'+job.id+'/wip-workpaper/native-subcontract-retainage';
function accepted(row:V,job:V,kind:string){
  const s=row.snapshot;
  if(row.action!=='accept'||s.kind!==kind||s.id!==row.record_id||s.tenantId!==job.tenantId||s.entityId!==job.entityId||
    s.state!=='accepted'||s.effectiveRevision!==row.number||s.revision!==row.number||s.reviewedBy!==row.actor||!s.reviewedBy||s.reviewedBy===s.preparedBy||
    proposalHash(s)!==row.snapshot_sha256)return workpaperCorrupt();
  return s as V;
}
async function proofs(c:PoolClient,job:V,docs:V[]){
  const retained:V[]=[];for(const d of docs){
    if(d.jobId!==job.id)continue;
    await verifyPrivateEvidence(c,job.id,{...d,kind:'job_document'},false);
    retained.push({jobId:job.id,documentId:d.documentId,versionId:d.versionId,sha256:d.sha256});
  }return retained;
}
async function billProof(c:PoolClient,job:V,row:V){
  const s=accepted(row,job,'bill'),p=s.packet,calc=p.calculation,hold=calc.subcontractRetainage,src=p.source.effective;
  if(src.snapshot.jobId!==job.id||src.snapshot.branchId!==job.branchId||src.snapshot.packet.job.customerId!==job.customerId||!hold||
    !calc.ready||calc.bookAuthority!=='quickbooks'||calc.financialEffect!=='none'||!equal(payableCalculation('bill',s.data,p),calc))return workpaperCorrupt();
  const origin=(await c.query('SELECT record_id,action,snapshot_sha256,snapshot FROM roof_ops.cost_version WHERE id=$1 AND record_id=$2',[src.versionId,p.source.id])).rows[0];
  if(!origin||origin.action!=='accept'||origin.snapshot_sha256!==src.sha256||proposalHash(origin.snapshot)!==src.sha256||
    !equal(origin.snapshot,src.snapshot)||s.data.sourceId!==p.source.id||s.data.sourceVersionId!==src.versionId)return workpaperCorrupt();
  return {id:s.id,versionId:row.id,sha256:row.snapshot_sha256,revision:row.number,jobId:job.id,vendorId:calc.vendorId,vendorName:calc.vendorName,
    reference:calc.reference,date:s.data.accountingDate,agreementReference:hold.agreementReference,grossBillCents:calc.totalCents,amountCents:hold.heldCents,
    incrementalCostCents:'0',eligibleForAdditionalCost:false,sourceStatus:'accepted_preparation',reviewedBy:row.actor,reviewedAt:row.created_at.toISOString(),
    costSource:{id:p.source.id,versionId:src.versionId,sha256:src.sha256},documents:await proofs(c,job,p.documents),apiPath:root(job)+'/bills/'+row.id};
}
async function releaseProof(c:PoolClient,job:V,row:V,bill:V){
  const s=accepted(row,job,'retainage_release'),d=s.data,p=s.packet,b=p.bill,calc=p.calculation;
  if(d.billId!==bill.id||d.billVersionId!==bill.versionId||d.vendorId!==bill.vendorId||b.id!==bill.id||b.versionId!==bill.versionId||
    b.sha256!==bill.sha256||b.subcontractRetainage?.agreementReference!==bill.agreementReference||b.amountCents!==bill.grossBillCents||
    !calc.ready||calc.paymentReleased!==false||calc.postingAuthorized!==false||!equal(disbursementCalculation('retainage_release',d,p),calc)||
    BigInt(d.amountCents)<=0n||BigInt(d.amountCents)>BigInt(bill.amountCents)||d.releaseDate<bill.date)return workpaperCorrupt();
  return {id:s.id,versionId:row.id,sha256:row.snapshot_sha256,revision:row.number,jobId:job.id,vendorId:bill.vendorId,vendorName:bill.vendorName,
    reference:d.reference,date:d.releaseDate,agreementReference:bill.agreementReference,amountCents:d.amountCents,incrementalCostCents:'0',
    eligibleForAdditionalCost:false,sourceStatus:'accepted_release_authorization',paymentReleased:false,reviewedBy:row.actor,reviewedAt:row.created_at.toISOString(),
    bill:{id:bill.id,versionId:bill.versionId,sha256:bill.sha256,apiPath:bill.apiPath},documents:await proofs(c,job,p.documents),apiPath:root(job)+'/releases/'+row.id};
}
async function originalBill(c:PoolClient,job:V,versionId:string){
  const row=(await c.query(`SELECT * FROM roof_ops.payable_version WHERE id=$1 AND action='accept' AND snapshot->>'kind'='bill'
    AND snapshot#>>'{packet,source,effective,snapshot,jobId}'=$2 AND snapshot#>>'{packet,source,effective,snapshot,branchId}'=$3
    AND snapshot#>>'{packet,calculation,subcontractRetainage,heldCents}' IS NOT NULL`,[versionId,job.id,job.branchId])).rows[0];
  if(!row)return workpaperMissing();return billProof(c,job,row);
}
export async function nativeWipSubcontractRetainage(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  requireGrant(now,'finance:read',job.branchId);
  const positions:V[]=[];
  try{await disbursementMember(c,now,'disbursements:read',false);}catch(e){
    if(e instanceof ApiError&&e.status===403)return {scope:'restricted',positions,financialEffect:'none'};throw e;
  }
  const bills=(await c.query(`SELECT * FROM roof_ops.payable_version WHERE action='accept' AND snapshot->>'kind'='bill'
    AND snapshot#>>'{packet,source,effective,snapshot,jobId}'=$1 AND snapshot#>>'{packet,source,effective,snapshot,branchId}'=$2
    AND snapshot#>>'{packet,calculation,subcontractRetainage,heldCents}' IS NOT NULL AND snapshot#>>'{data,accountingDate}'<=$3::text
    AND created_at<(($3::date+1)::timestamp AT TIME ZONE 'America/Chicago') ORDER BY record_id,number`,[job.id,job.branchId,cutoff])).rows;
  const billVersions=new Map<string,V>(),byBill=new Map<string,V>();
  for(const row of bills){
    const b=await billProof(c,job,row);billVersions.set(b.versionId,b);
    let pos=byBill.get(b.id);
    if(!pos){pos={billId:b.id,heldCents:'0',releasedCents:'0',remainingHeldCents:'0',incrementalCostCents:'0',holds:[],releases:[]};byBill.set(b.id,pos);positions.push(pos);}
    if((pos.vendorId&&pos.vendorId!==b.vendorId)||BigInt(b.amountCents)<BigInt(pos.heldCents))return workpaperCorrupt();
    pos.holds.push({...b,changeCents:String(BigInt(b.amountCents)-BigInt(pos.heldCents))});
    Object.assign(pos,{versionId:b.versionId,vendorId:b.vendorId,vendorName:b.vendorName,reference:b.reference,agreementReference:b.agreementReference,
      grossBillCents:b.grossBillCents,heldCents:b.amountCents,remainingHeldCents:b.amountCents});
  }
  if(byBill.size){
    const releases=(await c.query(`SELECT * FROM roof_ops.disbursement_version WHERE action='accept' AND snapshot->>'kind'='retainage_release'
      AND snapshot#>>'{data,billId}'=ANY($1::text[]) AND snapshot#>>'{data,releaseDate}'<=$2::text
      AND created_at<(($2::date+1)::timestamp AT TIME ZONE 'America/Chicago') ORDER BY created_at,id`,[[...byBill.keys()],cutoff])).rows;
    const seen=new Set<string>();
    for(const row of releases){
      const d=row.snapshot.data,b=billVersions.get(d.billVersionId),pos=byBill.get(d.billId);
      if(!b||!pos||seen.has(row.record_id))return workpaperCorrupt();seen.add(row.record_id);
      const release=await releaseProof(c,job,row,b),remaining=BigInt(pos.remainingHeldCents)-BigInt(release.amountCents);
      if(remaining<0n)return workpaperCorrupt();pos.releases.push(release);pos.remainingHeldCents=String(remaining);
      pos.releasedCents=String(BigInt(pos.releasedCents)+BigInt(release.amountCents));
    }
  }
  return {scope:'available',positions,financialEffect:'none'};
}
export function registerNativeWipSubcontractRetainage(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const route='/v1/jobs/:jobId/wip-workpaper/native-subcontract-retainage';
  for(const suffix of ['/:cutoff','/bills/:id','/releases/:id'])app.get(route+suffix,{preHandler:guard},async(req,reply)=>{
    const p=req.params as V;exact(req.query as V,[]);
    const result=await withScope(pool,context(req),async c=>{
      const {now,job}=await signedJobAccess(c,context(req),id(p.jobId));
      if(p.cutoff){const report=await nativeWipSubcontractRetainage(c,now,job,accountingCutoff(p.cutoff));
        if(report.scope==='restricted')throw new ApiError('FORBIDDEN',403,'Current supplier payment access is required.');return report;}
      await disbursementMember(c,now,'disbursements:read',false);
      if(suffix==='/bills/:id')return {source:await originalBill(c,job,id(p.id))};
      const row=(await c.query("SELECT * FROM roof_ops.disbursement_version WHERE id=$1 AND action='accept' AND snapshot->>'kind'='retainage_release'",[id(p.id)])).rows[0];
      if(!row)return workpaperMissing();const b=await originalBill(c,job,id(row.snapshot.data.billVersionId));
      return {source:await releaseProof(c,job,row,b)};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
