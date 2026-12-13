import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {claimMember,claimJob,claimRetained} from '../claims/service.js';
import {collectionObservationData} from './data.js';

type V=Record<string,any>;
const fail=(code:string,status:number,message:string):never=>{throw new ApiError(code,status,message);};
const bad=():never=>fail('COLLECTION_OBSERVATION_INTEGRITY',503,'Collection observation history is inconsistent');
const id=(v:unknown):string=>{if(typeof v!=='string'||!uuidPattern.test(v))return fail('INVALID_REQUEST',400,'UUID required');return v.toLowerCase();};
const exact=(v:unknown,keys:string[])=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))fail('INVALID_REQUEST',400,'Invalid observation fields');};
const validReceipt=(v:unknown):boolean=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')==='record,versionId'&&typeof (v as V).versionId==='string'&&uuidPattern.test((v as V).versionId);
async function scheduler(c:PoolClient,ctx:RequestContext){await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);}

// Revalidate current claim scope and retained history before disclosing anything.
async function currentClaim(c:PoolClient,ctx:RequestContext,claimId:string,grant:string){
 const raw=(await c.query('SELECT * FROM roof_ops.insurance_claim WHERE id=$1',[id(claimId)])).rows[0];
 if(!raw)fail('NOT_FOUND',404,'Claim not found');const before=mapRow(raw) as V;
 const job=await claimJob(c,ctx,before.jobId,grant);
 const locked=(await c.query('SELECT * FROM roof_ops.insurance_claim WHERE id=$1 FOR SHARE',[before.id])).rows[0];
 if(!locked)fail('NOT_FOUND',404,'Claim not found');const claim=mapRow(locked) as V;
 if(claim.jobId!==job.id||claim.branchId!==job.branchId||['branchId','customerId','propertyId'].some(k=>claim.source?.[k]!==job[k])||claim.source?.revision>job.revision)bad();
 await claimRetained(c,claim);return {claim,job};
}

async function validateSource(c:PoolClient,r:V,claim:V){
 const s=r.source,keys=['branchId','claimRevision','claimSnapshot','claimVersionId','jobId'];
 if(!s||stableJSON(Object.keys(s).sort())!==stableJSON(keys)||s.branchId!==r.branchId||s.jobId!==r.jobId||r.claimId!==claim.id||claim.jobId!==r.jobId||claim.branchId!==r.branchId||!Number.isSafeInteger(s.claimRevision)||s.claimRevision<1||s.claimRevision>claim.revision||typeof s.claimVersionId!=='string'||!uuidPattern.test(s.claimVersionId))bad();
 const v=(await c.query('SELECT * FROM roof_ops.insurance_claim_version WHERE id=$1 AND record_id=$2 AND number=$3',[s.claimVersionId,r.claimId,s.claimRevision])).rows[0];
 if(!v||v.action!==(v.number===1?'create':'update')||stableJSON(v.snapshot)!==stableJSON(s.claimSnapshot)||proposalHash(v.snapshot)!==v.snapshot_sha256||v.snapshot?.id!==claim.id||v.snapshot?.revision!==s.claimRevision||v.snapshot?.jobId!==r.jobId||v.snapshot?.branchId!==r.branchId)bad();
 const proof=(await c.query("SELECT * FROM roof_ops.insurance_claim_command WHERE record_id=$1 AND response->>'versionId'=$2 LIMIT 2",[claim.id,v.id])).rows;
 const payload=v.action==='create'?{jobId:v.snapshot.jobId,jobRevision:v.snapshot.source.revision,data:v.snapshot.data}:{data:v.snapshot.data};
 const hash=proposalHash({action:v.action,recordId:v.action==='create'?null:claim.id,expected:v.action==='create'?null:v.number-1,p:payload});
 if(proof.length!==1||proof[0].subject!==v.actor||proof[0].request_hash!==hash||stableJSON(proof[0].response?.record)!==stableJSON(v.snapshot))bad();
 return s.claimRevision!==claim.revision;
}

async function validateVersion(c:PoolClient,r:V,v:V){
 const s=v.snapshot;
 if(v.record_id!==r.id||v.action!==(v.number===1?'create':'update')||!s||s.id!==r.id||s.revision!==v.number||s.tenantId!==r.tenantId||s.entityId!==r.entityId||s.claimId!==r.claimId||s.jobId!==r.jobId||s.branchId!==r.branchId||s.createdBy!==r.createdBy||s.createdAt!==r.createdAt||stableJSON(s.source)!==stableJSON(r.source)||proposalHash(s)!==v.snapshot_sha256||v.number===1&&v.actor!==r.createdBy)bad();
 try{if(stableJSON(collectionObservationData(s.data))!==stableJSON(s.data))bad();}catch{bad();}
 const proof=(await c.query("SELECT * FROM roof_ops.claim_collection_observation_command WHERE record_id=$1 AND response->>'versionId'=$2 LIMIT 2",[r.id,v.id])).rows;
 const p=v.action==='create'?{claimId:s.claimId,claimRevision:s.source.claimRevision,data:s.data}:{data:s.data};
 const hash=proposalHash({action:v.action,recordId:v.action==='create'?null:r.id,expected:v.action==='create'?null:v.number-1,p});
 if(proof.length!==1||!validReceipt(proof[0].response)||proof[0].subject!==v.actor||proof[0].request_hash!==hash||stableJSON(proof[0].response?.record)!==stableJSON(s))bad();
}
async function retained(c:PoolClient,r:V){
 const versions=(await c.query('SELECT * FROM roof_ops.claim_collection_observation_version WHERE record_id=$1 AND number=ANY($2::int[]) ORDER BY number',[r.id,[1,r.revision]])).rows;
 const first=versions.find(v=>v.number===1),latest=versions.find(v=>v.number===r.revision);
 if(!first||!latest||latest.snapshot_sha256!==proposalHash(r)||stableJSON(latest.snapshot)!==stableJSON(r))bad();
 for(const v of versions)await validateVersion(c,r,v);
}
async function observationRow(c:PoolClient,ctx:RequestContext,recordId:string,grant:string){
 const raw=(await c.query('SELECT * FROM roof_ops.claim_collection_observation WHERE id=$1',[id(recordId)])).rows[0];
 if(!raw)fail('NOT_FOUND',404,'Observation not found');const before=mapRow(raw) as V;
 const {claim,job}=await currentClaim(c,ctx,before.claimId,grant);
 const locked=(await c.query('SELECT * FROM roof_ops.claim_collection_observation WHERE id=$1 FOR SHARE',[before.id])).rows[0];
 if(!locked)fail('NOT_FOUND',404,'Observation not found');const r=mapRow(locked) as V;
 if(r.claimId!==before.claimId)bad();const sourceStale=await validateSource(c,r,claim);return {r,claim,job,sourceStale};
}

/** Read-only, staff-reported collection observations; no receivable or money movement. */
export async function collectionObservationRead(pool:Pool,ctx:RequestContext,kind:'list'|'get'|'versions',q:V={}){
 return withScope(pool,ctx,async c=>{
  const now=await claimMember(c,ctx,'claim-collections:read');
  if(kind==='list'){
   const claimId=id(q.claimId),limit=Number(q.limit??100),after=q.afterId?id(q.afterId):null;
   if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('INVALID_REQUEST',400,'Limit must be 1 to 100');
   const {claim}=await currentClaim(c,now,claimId,'claim-collections:read');
   const rows=(await c.query('SELECT * FROM roof_ops.claim_collection_observation WHERE claim_id=$1 AND branch_id=$2 AND ($3::uuid IS NULL OR id>$3) ORDER BY id LIMIT $4 FOR SHARE',[claimId,claim.branchId,after,limit+1])).rows;
   const items:V[]=[];for(const raw of rows.slice(0,limit)){const r=mapRow(raw) as V;await retained(c,r);items.push({...r,sourceStale:await validateSource(c,r,claim)});}
   return {items,nextCursor:rows.length>limit?items.at(-1)!.id:null};
  }
  const {r,sourceStale}=await observationRow(c,now,q.id,'claim-collections:read');await retained(c,r);
  if(kind==='get')return {...r,sourceStale,sha256:proposalHash(r)};
  const limit=Number(q.limit??100),after=Number(q.afterVersion??0);if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(after)||after<0)fail('INVALID_REQUEST',400,'Invalid history cursor');
  const rows=(await c.query('SELECT * FROM roof_ops.claim_collection_observation_version WHERE record_id=$1 AND number>$2 ORDER BY number LIMIT $3',[r.id,after,limit+1])).rows,shown=rows.slice(0,limit);
  if(after<r.revision&&!shown.length)bad();for(const [i,v] of shown.entries()){if(v.number!==after+i+1||v.number>r.revision)bad();await validateVersion(c,r,v);}
  return {versions:shown.map(mapRow),nextVersion:rows.length>limit?shown.at(-1)!.number:null};
 });
}

/** Idempotent create/update with immutable snapshots and optimistic revision. */
export async function collectionObservationCommand(pool:Pool,ctx:RequestContext,action:'create'|'update',input:unknown,key:string,recordId?:string,expected?:number){
 if(!['create','update'].includes(action)||typeof key!=='string'||!key||key.trim()!==key||key.length>180||/[\x00-\x1f\x7f]/.test(key))fail('INVALID_REQUEST',400,'Valid action and idempotency key required');
 let p:V;if(action==='create'){exact(input,['claimId','claimRevision','data']);const v=input as V;if(!Number.isSafeInteger(v.claimRevision)||v.claimRevision<1)fail('INVALID_REQUEST',400,'Positive claim revision required');p={claimId:id(v.claimId),claimRevision:v.claimRevision,data:collectionObservationData(v.data)};}
 else{recordId=id(recordId);if(!Number.isSafeInteger(expected)||expected!<1)fail('INVALID_REQUEST',400,'Positive observation revision required');exact(input,['data']);p={data:collectionObservationData((input as V).data)};}
 const hash=proposalHash({action,recordId:recordId??null,expected:expected??null,p});
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const now=await claimMember(c,ctx,'claim-collections:write');
  requireGrant(now,'claim-collections:read');requireGrant(now,'claims:write');await scheduler(c,now);
  const prior=(await c.query('SELECT * FROM roof_ops.claim_collection_observation_command WHERE subject=$1 AND key=$2',[ctx.subject,key])).rows[0];
  if(prior){
   if(prior.request_hash!==hash)fail('IDEMPOTENCY_CONFLICT',409,'Key used for a different request');
   if(!validReceipt(prior.response))bad();
   const {r,sourceStale}=await observationRow(c,now,prior.record_id,'claim-collections:write');await retained(c,r);
   const v=(await c.query('SELECT * FROM roof_ops.claim_collection_observation_version WHERE id=$1',[prior.response?.versionId])).rows[0];
   if(!v||v.record_id!==r.id||v.actor!==ctx.subject||v.action!==action||v.number!==(action==='create'?1:expected!+1)||stableJSON(v.snapshot?.source)!==stableJSON(r.source)||stableJSON(v.snapshot?.data)!==stableJSON(p.data)||action==='create'&&(v.snapshot?.claimId!==p.claimId||v.snapshot?.source?.claimRevision!==p.claimRevision)||proposalHash(v.snapshot)!==v.snapshot_sha256||stableJSON(v.snapshot)!==stableJSON(prior.response.record))bad();
   return {result:{...prior.response,sourceStale},replayed:true};
  }
  let r:V,sourceStale=false;
  if(action==='create'){
   const {claim,job}=await currentClaim(c,now,p.claimId,'claim-collections:write');
   if(claim.revision!==p.claimRevision)fail('REVISION_CONFLICT',409,'Claim changed; refresh and review');
   if(job.state==='archived')fail('JOB_ARCHIVED',409,'Archived jobs cannot accept observations');
   const v=(await c.query('SELECT * FROM roof_ops.insurance_claim_version WHERE record_id=$1 AND number=$2',[claim.id,claim.revision])).rows[0];
   if(!v||stableJSON(v.snapshot)!==stableJSON(claim)||proposalHash(v.snapshot)!==v.snapshot_sha256)bad();
   const source={claimVersionId:v.id,claimRevision:claim.revision,claimSnapshot:v.snapshot,jobId:job.id,branchId:job.branchId},newId=randomUUID();
   await c.query('INSERT INTO roof_ops.claim_collection_observation(tenant_id,entity_id,id,claim_id,job_id,branch_id,source,data,revision,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,1,$9)',[ctx.tenantId,ctx.entityId,newId,claim.id,job.id,job.branchId,source,p.data,ctx.subject]);
   r=(await observationRow(c,now,newId,'claim-collections:write')).r;
  }else{
   const found=await observationRow(c,now,recordId!,'claim-collections:write');r=found.r;sourceStale=found.sourceStale;await retained(c,r);
   if(found.job.state==='archived')fail('JOB_ARCHIVED',409,'Archived jobs cannot accept observations');
   if(r.revision!==expected)fail('REVISION_CONFLICT',409,'Observation changed; refresh and review');
   await c.query('UPDATE roof_ops.claim_collection_observation SET data=$2,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[r.id,p.data]);r=(await observationRow(c,now,r.id,'claim-collections:write')).r;
  }
  const versionId=randomUUID(),result={record:r,versionId};
  await c.query('INSERT INTO roof_ops.claim_collection_observation_version(tenant_id,entity_id,id,record_id,number,action,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[ctx.tenantId,ctx.entityId,versionId,r.id,r.revision,action,ctx.subject,ctx.requestId,r,proposalHash(r)]);
  await c.query('INSERT INTO roof_ops.claim_collection_observation_command(tenant_id,entity_id,subject,key,request_hash,record_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[ctx.tenantId,ctx.entityId,ctx.subject,key,hash,r.id,result]);
  return {result:{...result,sourceStale},replayed:false};
 });}catch(e){if(attempt<2&&['40001','40P01'].includes((e as V).code))continue;throw safeDatabaseError(e);}
}
