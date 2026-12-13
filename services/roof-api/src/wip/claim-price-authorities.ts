import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,sha,type V} from '../claims/amendment-base.js';
import {instrumentState} from '../claims/amendment-instruments.js';
import {amendmentAccess,amendmentAt,amendmentTable} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {workpaperCorrupt,workpaperMissing} from './contract-facts.js';
import {signedJobAccess} from './signed-job-base.js';

const claimGrants=['claims:read','supplements:read'];
async function sourceChain(c:PoolClient,job:V,claimId:string,changeId:string){
  const amendment=await amendmentAt(c,claimId,changeId);
  if(!amendment||amendment.jobId!==job.id||amendment.branchId!==job.branchId||amendment.base.customerId!==job.customerId)return workpaperMissing();
  const state=await instrumentState(c,amendment);
  return {amendment,authorities:state.authorities};
}
function edition(job:V,a:V,authorities:V[],index:number):V{
  const v=authorities[index]!,original=authorities[0]!;
  return {sourceKind:'claim_amendment',jobId:job.id,claimId:a.claimId,changeId:a.amendmentId,customerId:job.customerId,
    id:v.id,revision:v.revision,sha256:v.sha256,reference:a.title,baseSha256:a.base.sha256,signedDate:v.signedDate,
    effectiveDate:v.effectiveDate,verifiedAt:v.verifiedAt,amountCents:v.netChangeCents,instrumentSha256:v.evidence.sha256,
    originalInstrumentSha256:original.evidence.sha256,priorInstrumentSha256s:authorities.slice(0,index).map(p=>p.evidence.sha256),
    apiPath:'/v1/jobs/'+job.id+'/wip-workpaper/claim-price-authorities/'+a.amendmentId+'/'+v.sha256};
}
function privateSource(a:V,authorities:V[],index:number){
  return a.base.evidence.kind==='job_document'||authorities.slice(0,index+1).some(v=>v.evidence.kind==='job_document');
}
export async function claimPriceAuthorities(c:PoolClient,now:RequestContext,job:V,cutoff:string):Promise<{scope:'available'|'restricted';items:V[]}>{
  for(const g of ['jobs:read','contracts:read','finance:read'])requireGrant(now,g,job.branchId);
  if(!claimGrants.every(g=>now.grants.includes(g)))return {scope:'restricted',items:[]};
  const docs=now.grants.includes('documents:read'),items:V[]=[],checkedClaims=new Set<string>();
  const rows=(await c.query('SELECT claim_id,amendment_id FROM '+amendmentTable+
    ' WHERE job_id=$1 AND branch_id=$2 AND revision=1 ORDER BY claim_id,amendment_id',[job.id,job.branchId])).rows;
  for(const row of rows){
    if(!checkedClaims.has(row.claim_id)){
      const granted=await amendmentAccess(c,now,row.claim_id,false);
      if(granted.job.id!==job.id||granted.job.customerId!==job.customerId)return workpaperCorrupt();
      checkedClaims.add(row.claim_id);
    }
    const {amendment,authorities}=await sourceChain(c,job,row.claim_id,row.amendment_id);
    let selected=-1;
    for(const [i,v] of authorities.entries())if(v.effectiveDate<=cutoff)selected=i;
    if(selected<0||!docs&&privateSource(amendment,authorities,selected))continue;
    items.push(edition(job,amendment,authorities,selected));
  }
  return {scope:docs?'available':'restricted',items};
}

/** Reproduce an already-pinned authority even after a later signature or rescission. */
export async function historicalClaimPriceProof(c:PoolClient,job:V,pin:V):Promise<{source:V;privateProof:boolean}>{
  const {amendment,authorities}=await sourceChain(c,job,pin.claimId,pin.changeId);
  const index=authorities.findIndex(v=>v.sha256===pin.sha256&&v.revision===pin.revision&&v.id===pin.id);
  if(index<0)return workpaperCorrupt();
  return {source:edition(job,amendment,authorities,index),privateProof:privateSource(amendment,authorities,index)};
}
export async function historicalClaimPriceAuthority(c:PoolClient,job:V,pin:V):Promise<V>{
  return (await historicalClaimPriceProof(c,job,pin)).source;
}

export function registerClaimPriceAuthorities(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/jobs/:jobId/wip-workpaper/claim-price-authorities/:changeId/:sha256';
  app.get(path,{preHandler:guard},async(req,reply)=>{
    const params=req.params as V;exact(req.query as V,[]);const jobId=id(params.jobId),changeId=id(params.changeId);
    if(!sha(params.sha256))return bad('Select the exact signed instrument checksum.');
    const report=await withScope(pool,context(req),async c=>{
      const {now,job}=await signedJobAccess(c,context(req),jobId);for(const g of ['finance:read',...claimGrants])requireGrant(now,g,job.branchId);
      const row=(await c.query('SELECT claim_id FROM '+amendmentTable+' WHERE job_id=$1 AND branch_id=$2 AND amendment_id=$3 AND revision=1',
        [job.id,job.branchId,changeId])).rows[0];
      if(!row)return workpaperMissing();
      const allowed=await amendmentAccess(c,now,row.claim_id,false);if(allowed.job.id!==job.id)return workpaperCorrupt();
      const {amendment,authorities}=await sourceChain(c,job,row.claim_id,changeId),index=authorities.findIndex(v=>v.sha256===params.sha256);
      if(index<0)return workpaperMissing();
      if(privateSource(amendment,authorities,index)&&!now.grants.includes('documents:read'))
        throw new ApiError('FORBIDDEN',403,'Document access is required to open this signed source.');
      const current=authorities[index]!,source=edition(job,amendment,authorities,index);
      return {authority:{...source,signerName:current.signerName,evidence:current.evidence,authorityKind:current.kind,
        originalEdition:current.originalEdition,originalDecision:current.originalDecision},history:authorities.slice(0,index+1).map(v=>({
        id:v.id,revision:v.revision,sha256:v.sha256,authorityKind:v.kind,effectiveDate:v.effectiveDate,amountCents:v.netChangeCents,instrumentSha256:v.evidence.sha256}))};
    },true);
    return reply.header('Cache-Control','private, no-store').send(report);
  });
}
