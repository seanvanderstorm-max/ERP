import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {getRecord,mapRow,checkJobIdentity,updateRecord} from '../records/repository.js';
import {appendAudit} from '../audit/append.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';

type V=Record<string,any>;
const fail=(code:string,status:number,message:string):never=>{throw new ApiError(code,status,message);};
function id(value:unknown):string{if(typeof value!=='string'||!uuidPattern.test(value))fail('INVALID_REQUEST',400,'UUID required');return String(value).toLowerCase();}
function text(value:unknown):string{if(typeof value!=='string'||!value.trim()||value.length>4000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))fail('INVALID_REQUEST',400,'A reason is required');return String(value).trim();}
function exact(value:unknown,keys:string[]){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))fail('INVALID_REQUEST',400,'Invalid request fields');}
const sourceOf=(job:V)=>({revision:job.revision,branchId:job.branchId,customerId:job.customerId,propertyId:job.propertyId});
const targetOf=(v:V)=>{exact(v,['branchId','customerId','propertyId']);return {branchId:id(v.branchId),customerId:id(v.customerId),propertyId:id(v.propertyId)};};
export async function identityMember(c:PoolClient,ctx:RequestContext,grant:string,lock=true){
 requireGrant(ctx,'jobs:read');requireGrant(ctx,'customers:read');requireGrant(ctx,'properties:read');requireGrant(ctx,'job-identity:read');requireGrant(ctx,grant);
 const query=lock?'SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3':'SELECT * FROM roof_ops.identity_member WHERE id=$1 AND tenant_id=$2 AND entity_id=$3 AND disabled_at IS NULL';
 const m=(await c.query(query,[id(ctx.subject),ctx.tenantId,ctx.entityId])).rows[0];
 if(!m)fail('FORBIDDEN',403,'Current membership required');
 const now={...ctx,branchIds:ctx.branchIds.filter(b=>m.branch_ids.includes(b)),grants:ctx.grants.filter(g=>m.grants.includes(g))};
 requireGrant(now,'jobs:read');requireGrant(now,'customers:read');requireGrant(now,'properties:read');requireGrant(now,'job-identity:read');requireGrant(now,grant);return now;
}
export async function identityVisibility(c:PoolClient,ctx:RequestContext,r:V,lock=true){
 const current=(await c.query('SELECT branch_id FROM roof_ops.job WHERE id=$1',[r.jobId])).rows[0];
 if(!current)fail('FORBIDDEN',403,'Current job access is required');
 requireGrant(ctx,'jobs:read',current.branch_id);
 for(const branch of [...new Set<string>([r.sourceBranchId,r.targetBranchId,current.branch_id])].sort()){
  requireGrant(ctx,'job-identity:read',branch);
  const active=lock?await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branch]):await c.query('SELECT id FROM roof_ops.branch WHERE id=$1 AND disabled_at IS NULL',[branch]);
  if(!active.rowCount)fail('FORBIDDEN',403,'Current branch access is required');
 }
 // Lock the job only after all branch locks. Detect a concurrent move during
 // read-only requests before returning any retained source or target details.
 const confirmed=(await c.query('SELECT branch_id FROM roof_ops.job WHERE id=$1'+(lock?' FOR SHARE':''),[r.jobId])).rows[0];
 if(!confirmed||confirmed.branch_id!==current.branch_id)fail('FORBIDDEN',403,'Current job access is required');
}
async function row(c:PoolClient,ctx:RequestContext,recordId:string){
 const raw=(await c.query('SELECT * FROM roof_ops.job_identity_request WHERE id=$1',[id(recordId)])).rows[0];
 if(!raw)fail('NOT_FOUND',404,'Request not found');const r=mapRow(raw) as V;await identityVisibility(c,ctx,r);return r;
}
export async function identityRetained(c:PoolClient,r:V){
 const v=(await c.query('SELECT * FROM roof_ops.job_identity_request_version WHERE record_id=$1 AND number=$2',[r.id,r.revision])).rows[0];
 if(!v||proposalHash(r)!==v.snapshot_sha256||stableJSON(v.snapshot)!==stableJSON(r))fail('JOB_IDENTITY_REQUEST_INTEGRITY',503,'Retained request history is inconsistent');
 return v;
}
export async function validateAppliedResponse(c:PoolClient,response:V,version:V){
 const job=response?.job,r=version.snapshot;
 if(!job||job.id!==r.jobId||job.tenantId!==r.tenantId||job.entityId!==r.entityId||job.revision!==r.source.revision+1||
  ['branchId','customerId','propertyId'].some(k=>job[k]!==r.target[k])||typeof response.auditEventId!=='string')
  fail('JOB_IDENTITY_REQUEST_INTEGRITY',503,'Applied request receipt is inconsistent');
 const audit=(await c.query('SELECT * FROM roof_ops.audit_event WHERE id=$1',[response.auditEventId])).rows[0];
 if(!audit||audit.object_kind!=='jobs'||audit.object_id!==r.jobId||audit.action!=='update'||audit.actor_id!==version.actor||audit.request_id!==version.request_id||audit.command_id!==version.id||audit.before_revision!==r.source.revision||audit.after_revision!==job.revision)
  fail('JOB_IDENTITY_REQUEST_INTEGRITY',503,'Applied request audit is inconsistent');
}
async function lock(c:PoolClient,ctx:RequestContext){await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);}
async function fresh(c:PoolClient,ctx:RequestContext,jobId:string,revision:number,target:V,grant:string){
 const result=await checkJobIdentity(c,ctx,jobId,revision,target,grant);
 if(result.status==='no_change')fail('JOB_IDENTITY_NO_CHANGE',422,'Select a different job identity');
 const job=await getRecord(c,ctx,'jobs',jobId);return {source:sourceOf(job),advisory:result.status};
}
export async function jobIdentityRead(pool:Pool,ctx:RequestContext,kind:'list'|'get'|'versions',q:V={}){
 return withScope(pool,ctx,async c=>{
  const now=await identityMember(c,ctx,'job-identity:read');
  if(kind==='list'){
   const jobId=id(q.jobId),limit=Number(q.limit??100),after=q.afterId?id(q.afterId):null;
   if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('INVALID_REQUEST',400,'Limit must be 1 to 100');
   await getRecord(c,now,'jobs',jobId);
   const rows=(await c.query(`SELECT r.* FROM roof_ops.job_identity_request r
    JOIN roof_ops.branch a ON a.tenant_id=r.tenant_id AND a.entity_id=r.entity_id AND a.id=r.source_branch_id AND a.disabled_at IS NULL
    JOIN roof_ops.branch b ON b.tenant_id=r.tenant_id AND b.entity_id=r.entity_id AND b.id=r.target_branch_id AND b.disabled_at IS NULL
    WHERE r.job_id=$1 AND r.source_branch_id=ANY($2::uuid[]) AND r.target_branch_id=ANY($2::uuid[]) AND($3::uuid IS NULL OR r.id>$3) ORDER BY r.id LIMIT $4`,[jobId,now.branchIds,after,limit+1])).rows;
   const records=[];for(const raw of rows.slice(0,limit)){const r=mapRow(raw) as V;await identityVisibility(c,now,r);await identityRetained(c,r);records.push(r);}
   return {records,nextCursor:rows.length>limit?records.at(-1)!.id:null};
  }
  const r=await row(c,now,q.id);await identityRetained(c,r);
  if(kind==='get')return {...r,sha256:proposalHash(r)};
  const after=Number(q.afterVersion??0),limit=Number(q.limit??100);
  if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>100)fail('INVALID_REQUEST',400,'Invalid history cursor');
  const rows=(await c.query('SELECT * FROM roof_ops.job_identity_request_version WHERE record_id=$1 AND number>$2 ORDER BY number LIMIT $3',[r.id,after,limit+1])).rows,records=rows.slice(0,limit).map(mapRow);
  return {records,nextVersion:rows.length>limit?records.at(-1)!.number:null};
 });
}
export async function jobIdentityCommand(pool:Pool,ctx:RequestContext,action:string,input:V,key:string,recordId?:string,expected?:number){
 const grant=action==='apply'?'job-identity:apply':['review','reject'].includes(action)?'job-identity:review':'job-identity:write';
 if(!['create','submit','review','reject','withdraw','apply'].includes(action)||typeof key!=='string'||!key||key.trim()!==key||key.length>180||/[\x00-\x1f\x7f]/.test(key))fail('INVALID_REQUEST',400,'Valid action and idempotency key required');
 let p:V;
 if(action==='create'){exact(input,['jobId','jobRevision','target','reason']);if(!Number.isSafeInteger(input.jobRevision)||input.jobRevision<1)fail('INVALID_REQUEST',400,'Positive job revision required');p={jobId:id(input.jobId),jobRevision:input.jobRevision,target:targetOf(input.target),reason:text(input.reason)};}
 else{recordId=id(recordId);if(!Number.isSafeInteger(expected)||expected!<1)fail('INVALID_REQUEST',400,'Positive revision required');const hashed=['review','apply'].includes(action);exact(input,hashed?['reason','sha256']:['reason']);p={reason:text(input.reason),...(hashed?{sha256:input.sha256}:{})};if(hashed&&(typeof p.sha256!=='string'||!/^[a-f0-9]{64}$/.test(p.sha256)))fail('INVALID_REQUEST',400,'Exact reviewed hash required');}
 const hash=proposalHash({action,recordId:recordId??null,expected:expected??null,p});
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const now=await identityMember(c,ctx,grant);if(action==='apply')await identityMember(c,ctx,'jobs:update');await lock(c,now);
  const replay=(await c.query('SELECT * FROM roof_ops.job_identity_request_command WHERE subject=$1 AND key=$2',[ctx.subject,key])).rows[0];
  if(replay){
   if(replay.request_hash!==hash)fail('IDEMPOTENCY_CONFLICT',409,'Key used for a different request');
   const r=await row(c,now,replay.record_id);await identityRetained(c,r);
   const v=(await c.query('SELECT * FROM roof_ops.job_identity_request_version WHERE id=$1',[replay.response?.versionId])).rows[0];
   if(!v||v.record_id!==r.id||v.actor!==ctx.subject||proposalHash(v.snapshot)!==v.snapshot_sha256||stableJSON(v.snapshot)!==stableJSON(replay.response.record))fail('JOB_IDENTITY_REQUEST_INTEGRITY',503,'Retained command differs from history');
   if(v.action==='apply')await validateAppliedResponse(c,replay.response,v);
   return {result:replay.response,replayed:true};
  }
  let r:V|null=null;let appliedJob:V|undefined;let auditEventId:string|undefined;const versionId=randomUUID();
  if(action==='create'){
   const job=await getRecord(c,now,'jobs',p.jobId);
   await identityVisibility(c,now,{jobId:p.jobId,sourceBranchId:job.branchId,targetBranchId:p.target.branchId});
   const checked=await fresh(c,now,p.jobId,p.jobRevision,p.target,grant);
   const newId=randomUUID();
   await c.query(`INSERT INTO roof_ops.job_identity_request(tenant_id,entity_id,id,job_id,source_branch_id,target_branch_id,source,target,reason,advisory,state,prepared_by,revision)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'draft',$11,1)`,[ctx.tenantId,ctx.entityId,newId,p.jobId,checked.source.branchId,p.target.branchId,checked.source,p.target,p.reason,checked.advisory,ctx.subject]);
   r=await row(c,now,newId);
  }else{
   r=await row(c,now,recordId!);await identityRetained(c,r);
   if(r.revision!==expected)fail('REVISION_CONFLICT',409,'Request changed; refresh and review');
   if(action==='submit'||action==='review'||action==='apply'){
    if(r.state!==(action==='submit'?'draft':action==='review'?'in_review':'reviewed'))fail('INVALID_STATE',409,'Request is not ready for this action');
    const checked=await fresh(c,now,r.jobId,r.source.revision,r.target,grant);
    if(stableJSON(checked.source)!==stableJSON(r.source)||checked.advisory!==r.advisory)fail('JOB_IDENTITY_REQUEST_STALE',409,'Job or retained dependencies changed; create a new request');
    if(action==='apply'&&checked.advisory!=='allowed_at_check')fail('JOB_IDENTITY_RETAINED',409,'Retained records prevent this identity correction');
   }else if(action==='reject'?r.state!=='in_review':!['draft','in_review'].includes(r.state))fail('INVALID_STATE',409,'Request is not ready for this action');
   if(['review','reject'].includes(action)&&r.preparedBy===ctx.subject)fail('SEPARATE_REVIEWER_REQUIRED',403,'A different permitted member must review');
   if(['review','apply'].includes(action)&&proposalHash(r)!==p.sha256)fail('PREVIEW_CONFLICT',409,'Review the exact request');
   if(action==='apply'){
    // Verify the complete version/receipt chain, including the independent
    // reviewer and the hash bound to the exact submitted request, before any
    // mutation. Scope this to the selected request to avoid unrelated history.
    const {scopedJobIdentityManifest}=await import('./manifest.js');
    const proof=await scopedJobIdentityManifest(c,now,r.id);
    if(proof.records.length!==1)fail('JOB_IDENTITY_REQUEST_INTEGRITY',503,'Reviewed request proof is unavailable');
    appliedJob=await updateRecord(c,now,'jobs',r.jobId,r.source.revision,r.target);
    auditEventId=await appendAudit(c,now,{kind:'jobs',record:appliedJob as any,action:'update',commandId:versionId,beforeRevision:r.source.revision});
   }
   const state=action==='submit'?'in_review':action==='review'?'reviewed':action==='reject'?'rejected':action==='apply'?'applied':'withdrawn';
   await c.query('UPDATE roof_ops.job_identity_request SET state=$2,reviewed_by=$3,review_notes=$4,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[r.id,state,action==='apply'?r.reviewedBy:['review','reject'].includes(action)?ctx.subject:null,action==='apply'?r.reviewNotes:p.reason]);r=await row(c,now,r.id);
  }
  const result={record:r,versionId,...(appliedJob?{job:appliedJob,auditEventId}:{})};
  await c.query('INSERT INTO roof_ops.job_identity_request_version(tenant_id,entity_id,id,record_id,number,action,reason,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[ctx.tenantId,ctx.entityId,versionId,r!.id,r!.revision,action,p.reason,ctx.subject,ctx.requestId,r,proposalHash(r)]);
  await c.query('INSERT INTO roof_ops.job_identity_request_command(tenant_id,entity_id,subject,key,request_hash,record_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[ctx.tenantId,ctx.entityId,ctx.subject,key,hash,r!.id,result]);return {result,replayed:false};
 });}catch(e){if(attempt<2&&['40001','40P01'].includes((e as V).code))continue;throw safeDatabaseError(e);}
}
