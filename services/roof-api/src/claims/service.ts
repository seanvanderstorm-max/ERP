import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {getRecord,mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
type V=Record<string,any>;
const fail=(code:string,status:number,message:string):never=>{throw new ApiError(code,status,message);};
const id=(v:unknown):string=>{if(typeof v!=='string'||!uuidPattern.test(v))return fail('INVALID_REQUEST',400,'UUID required');return v.toLowerCase();};
const exact=(v:unknown,keys:string[])=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))fail('INVALID_REQUEST',400,'Invalid claim fields');};
const field=(v:unknown,max:number,required=false):string=>{if(typeof v!=='string'||v.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)||(required&&!v.trim()))return fail('INVALID_REQUEST',400,'Invalid claim text');return v.trim();};
export function claimData(input:unknown){
 const keys=['carrier','claimReference','lossDate','adjusterName','adjusterContact','status','notes'];exact(input,keys);const d=input as V;
 const loss=field(d.lossDate,10,true);if(!/^\d{4}-\d{2}-\d{2}$/.test(loss)||!Number.isFinite(Date.parse(loss+'T00:00:00Z'))||new Date(loss+'T00:00:00Z').toISOString().slice(0,10)!==loss||loss>new Date().toISOString().slice(0,10))fail('INVALID_REQUEST',400,'A valid past or current loss date is required');
 if(!['reported','filed','inspection_scheduled','under_review','decision_received','closed'].includes(d.status))fail('INVALID_REQUEST',400,'Invalid observed claim status');
 return {carrier:field(d.carrier,200,true),claimReference:field(d.claimReference,120,true),lossDate:loss,adjusterName:field(d.adjusterName,160),adjusterContact:field(d.adjusterContact,200),status:d.status,notes:field(d.notes,4000)};
}
const sourceOf=(j:V)=>({revision:j.revision,branchId:j.branchId,customerId:j.customerId,propertyId:j.propertyId});
export async function claimMember(c:PoolClient,ctx:RequestContext,grant:string,lock=true){
 requireGrant(ctx,'jobs:read');requireGrant(ctx,'claims:read');requireGrant(ctx,grant);id(ctx.subject);
 const sql=lock?'SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3':'SELECT * FROM roof_ops.identity_member WHERE id=$1 AND tenant_id=$2 AND entity_id=$3 AND disabled_at IS NULL';
 const m=(await c.query(sql,[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];if(!m)fail('FORBIDDEN',403,'Current membership required');
 const now={...ctx,branchIds:ctx.branchIds.filter(b=>m.branch_ids.includes(b)),grants:ctx.grants.filter(g=>m.grants.includes(g))};
 requireGrant(now,'jobs:read');requireGrant(now,'claims:read');requireGrant(now,grant);return now;
}
async function scheduler(c:PoolClient,ctx:RequestContext){await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);}
export async function claimJob(c:PoolClient,ctx:RequestContext,jobId:string,grant:string,lock=true,allowInactiveForRecovery=false){
 if(lock&&allowInactiveForRecovery)throw new Error('Inactive branches are recovery-only');
 const j=await getRecord(c,ctx,'jobs',id(jobId)) as V;requireGrant(ctx,grant,j.branchId);requireGrant(ctx,'claims:read',j.branchId);
 const active=lock?await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[j.branchId]):await c.query('SELECT id FROM roof_ops.branch WHERE id=$1 AND ($2::boolean OR disabled_at IS NULL)',[j.branchId,allowInactiveForRecovery]);
 if(!active.rowCount)fail('NOT_FOUND',404,'Job not found');
 const locked=(await c.query('SELECT branch_id,customer_id,property_id,revision,state FROM roof_ops.job WHERE id=$1'+(lock?' FOR SHARE':''),[id(jobId)])).rows[0];
 if(!locked||locked.branch_id!==j.branchId)fail('NOT_FOUND',404,'Job not found');
 return {...j,branchId:locked.branch_id,customerId:locked.customer_id,propertyId:locked.property_id,revision:locked.revision,state:locked.state} as V;
}
export async function claimRetained(c:PoolClient,r:V){
 const versions=(await c.query('SELECT * FROM roof_ops.insurance_claim_version WHERE record_id=$1 AND number=ANY($2::int[]) ORDER BY number',[r.id,[1,r.revision]])).rows;
 const first=versions.find(v=>v.number===1),latest=versions.find(v=>v.number===r.revision);
 if(!first||!latest||latest.snapshot_sha256!==proposalHash(r)||stableJSON(latest.snapshot)!==stableJSON(r)||first.actor!==r.createdBy)fail('CLAIM_INTEGRITY',503,'Claim history is inconsistent');
 const ids=versions.map(v=>v.id),commands=(await c.query("SELECT * FROM roof_ops.insurance_claim_command WHERE record_id=$1 AND response->>'versionId'=ANY($2::text[])",[r.id,ids])).rows;
 for(const v of versions){const s=v.snapshot;
  if(v.record_id!==r.id||v.action!==(v.number===1?'create':'update')||!s||s.id!==r.id||s.revision!==v.number||s.tenantId!==r.tenantId||s.entityId!==r.entityId||s.jobId!==r.jobId||s.branchId!==r.branchId||s.createdBy!==r.createdBy||s.createdAt!==r.createdAt||stableJSON(s.source)!==stableJSON(r.source)||proposalHash(s)!==v.snapshot_sha256)fail('CLAIM_INTEGRITY',503,'Claim history is inconsistent');
  try{if(stableJSON(claimData(s.data))!==stableJSON(s.data))throw Error('invalid');}catch{fail('CLAIM_INTEGRITY',503,'Claim history is inconsistent');}
  const proof=commands.filter(d=>d.response?.versionId===v.id),p=v.action==='create'?{jobId:s.jobId,jobRevision:s.source.revision,data:s.data}:{data:s.data};
  const hash=proposalHash({action:v.action,recordId:v.action==='create'?null:r.id,expected:v.action==='create'?null:v.number-1,p});
  if(proof.length!==1||proof[0].subject!==v.actor||proof[0].request_hash!==hash||stableJSON(proof[0].response?.record)!==stableJSON(s))fail('CLAIM_INTEGRITY',503,'Claim history is inconsistent');
 }
 return latest;
}
async function row(c:PoolClient,ctx:RequestContext,recordId:string,grant:string,lock=true){
 const raw=(await c.query('SELECT * FROM roof_ops.insurance_claim WHERE id=$1',[id(recordId)])).rows[0];if(!raw)fail('NOT_FOUND',404,'Claim not found');const r=mapRow(raw) as V;
 const job=await claimJob(c,ctx,r.jobId,grant,lock);if(job.branchId!==r.branchId||['branchId','customerId','propertyId'].some(k=>job[k]!==r.source?.[k])||r.source?.revision>job.revision)fail('CLAIM_INTEGRITY',503,'Claim history is inconsistent');return {r,job};
}
export {row as scopedClaim};
export async function claimRead(pool:Pool,ctx:RequestContext,kind:'list'|'get'|'versions',q:V={}){return withScope(pool,ctx,async c=>{
 const now=await claimMember(c,ctx,'claims:read');
 if(kind==='list'){
  const jobId=id(q.jobId),limit=Number(q.limit??100),after=q.afterId?id(q.afterId):null;if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('INVALID_REQUEST',400,'Limit must be 1 to 100');
  const job=await claimJob(c,now,jobId,'claims:read');const rows=(await c.query('SELECT * FROM roof_ops.insurance_claim WHERE job_id=$1 AND branch_id=$2 AND ($3::uuid IS NULL OR id>$3) ORDER BY id LIMIT $4',[jobId,job.branchId,after,limit+1])).rows;
  const records=[];for(const raw of rows.slice(0,limit)){const r=mapRow(raw) as V;if(['branchId','customerId','propertyId'].some(k=>r.source?.[k]!==job[k])||r.source?.revision>job.revision)fail('CLAIM_INTEGRITY',503,'Claim history is inconsistent');await claimRetained(c,r);records.push(r);}return {records,nextCursor:rows.length>limit?records.at(-1)!.id:null};
 }
 const {r}=await row(c,now,q.id,'claims:read');await claimRetained(c,r);if(kind==='get')return {...r,sha256:proposalHash(r)};
 const limit=Number(q.limit??100),after=Number(q.afterVersion??0);if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(after)||after<0)fail('INVALID_REQUEST',400,'Invalid history cursor');
 const rows=(await c.query('SELECT * FROM roof_ops.insurance_claim_version WHERE record_id=$1 AND number>$2 ORDER BY number LIMIT $3',[r.id,after,limit+1])).rows;
 const shown=rows.slice(0,limit);if(after<r.revision&&!shown.length)fail('CLAIM_INTEGRITY',503,'Claim history is inconsistent');
 for(const [i,v] of shown.entries()){
  const s=v.snapshot;if(v.record_id!==r.id||v.number!==after+i+1||v.number>r.revision||v.action!==(v.number===1?'create':'update')||v.number===1&&v.actor!==r.createdBy||!s||s.id!==r.id||s.revision!==v.number||s.tenantId!==ctx.tenantId||s.entityId!==ctx.entityId||s.jobId!==r.jobId||s.branchId!==r.branchId||s.createdBy!==r.createdBy||stableJSON(s.source)!==stableJSON(r.source)||proposalHash(s)!==v.snapshot_sha256)fail('CLAIM_INTEGRITY',503,'Claim history is inconsistent');
  try{if(stableJSON(claimData(s.data))!==stableJSON(s.data))throw Error('invalid');}catch{fail('CLAIM_INTEGRITY',503,'Claim history is inconsistent');}
  const receipts=(await c.query("SELECT * FROM roof_ops.insurance_claim_command WHERE record_id=$1 AND response->>'versionId'=$2 LIMIT 2",[r.id,v.id])).rows;
  const p=v.action==='create'?{jobId:s.jobId,jobRevision:s.source.revision,data:s.data}:{data:s.data};
  const hash=proposalHash({action:v.action,recordId:v.action==='create'?null:r.id,expected:v.action==='create'?null:v.number-1,p});
  if(receipts.length!==1||receipts[0].subject!==v.actor||receipts[0].request_hash!==hash||stableJSON(receipts[0].response?.record)!==stableJSON(s))fail('CLAIM_INTEGRITY',503,'Claim history is inconsistent');
 }
 const records=shown.map(mapRow);return {records,nextVersion:rows.length>limit?records.at(-1)!.number:null};
});}
export async function claimCommand(pool:Pool,ctx:RequestContext,action:'create'|'update',input:unknown,key:string,recordId?:string,expected?:number){
 if(!['create','update'].includes(action)||typeof key!=='string'||!key||key.trim()!==key||key.length>180||/[\x00-\x1f\x7f]/.test(key))fail('INVALID_REQUEST',400,'Valid action and idempotency key required');
 let p:V;if(action==='create'){exact(input,['jobId','jobRevision','data']);const v=input as V;if(!Number.isSafeInteger(v.jobRevision)||v.jobRevision<1)fail('INVALID_REQUEST',400,'Positive job revision required');p={jobId:id(v.jobId),jobRevision:v.jobRevision,data:claimData(v.data)};}
 else{recordId=id(recordId);if(!Number.isSafeInteger(expected)||expected!<1)fail('INVALID_REQUEST',400,'Positive claim revision required');exact(input,['data']);p={data:claimData((input as V).data)};}
 const hash=proposalHash({action,recordId:recordId??null,expected:expected??null,p});
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const now=await claimMember(c,ctx,'claims:write');await scheduler(c,now);
  const prior=(await c.query('SELECT * FROM roof_ops.insurance_claim_command WHERE subject=$1 AND key=$2',[ctx.subject,key])).rows[0];
  if(prior){if(prior.request_hash!==hash)fail('IDEMPOTENCY_CONFLICT',409,'Key used for a different request');const {r}=await row(c,now,prior.record_id,'claims:write');await claimRetained(c,r);const v=(await c.query('SELECT * FROM roof_ops.insurance_claim_version WHERE id=$1',[prior.response?.versionId])).rows[0];if(!v||v.record_id!==r.id||v.actor!==ctx.subject||v.action!==action||v.number!==(action==='create'?1:expected!+1)||stableJSON(v.snapshot?.source)!==stableJSON(r.source)||stableJSON(v.snapshot?.data)!==stableJSON(p.data)||action==='create'&&(v.snapshot?.jobId!==p.jobId||v.snapshot?.source?.revision!==p.jobRevision)||proposalHash(v.snapshot)!==v.snapshot_sha256||stableJSON(v.snapshot)!==stableJSON(prior.response.record))fail('CLAIM_INTEGRITY',503,'Claim receipt is inconsistent');return {result:prior.response,replayed:true};}
  let r:V;if(action==='create'){
   const j=await claimJob(c,now,p.jobId,'claims:write');if(j.revision!==p.jobRevision)fail('REVISION_CONFLICT',409,'Job changed; refresh and review');if(j.state==='archived')fail('JOB_ARCHIVED',409,'Archived jobs cannot accept claim changes');const newId=randomUUID();
   await c.query('INSERT INTO roof_ops.insurance_claim(tenant_id,entity_id,id,job_id,branch_id,source,data,revision,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,1,$8)',[ctx.tenantId,ctx.entityId,newId,p.jobId,j.branchId,sourceOf(j),p.data,ctx.subject]);r=(await row(c,now,newId,'claims:write')).r;
  }else{
   const found=await row(c,now,recordId!,'claims:write');r=found.r;await claimRetained(c,r);if(found.job.state==='archived')fail('JOB_ARCHIVED',409,'Archived jobs cannot accept claim changes');if(r.revision!==expected)fail('REVISION_CONFLICT',409,'Claim changed; refresh and review');
   await c.query('UPDATE roof_ops.insurance_claim SET data=$2,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[r.id,p.data]);r=(await row(c,now,r.id,'claims:write')).r;
  }
  const versionId=randomUUID(),result={record:r,versionId};await c.query('INSERT INTO roof_ops.insurance_claim_version(tenant_id,entity_id,id,record_id,number,action,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[ctx.tenantId,ctx.entityId,versionId,r.id,r.revision,action,ctx.subject,ctx.requestId,r,proposalHash(r)]);
  await c.query('INSERT INTO roof_ops.insurance_claim_command(tenant_id,entity_id,subject,key,request_hash,record_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[ctx.tenantId,ctx.entityId,ctx.subject,key,hash,r.id,result]);return {result,replayed:false};
 });}catch(e){if(attempt<2&&['40001','40P01'].includes((e as V).code))continue;throw safeDatabaseError(e);}
}
