import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {getRecord,mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {claimJob,claimMember,claimRetained} from '../claims/service.js';
type V=Record<string,any>;
const fail=(code:string,status:number,message:string):never=>{throw new ApiError(code,status,message);};
const bad=():never=>fail('SUPPLEMENT_INTEGRITY',503,'Supplement history is inconsistent');
const id=(v:unknown):string=>{if(typeof v!=='string'||!uuidPattern.test(v))return fail('INVALID_REQUEST',400,'UUID required');return v.toLowerCase();};
const exact=(v:unknown,keys:string[])=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))fail('INVALID_REQUEST',400,'Invalid supplement fields');};
const field=(v:unknown,max:number,required=false):string=>{if(typeof v!=='string'||v.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)||(required&&!v.trim()))return fail('INVALID_REQUEST',400,'Invalid supplement text');return v.trim();};
const cents=(v:unknown):string=>{if(typeof v!=='string'||!/^(0|[1-9]\d{0,14})$/.test(v))return fail('INVALID_REQUEST',400,'Amount must be a canonical nonnegative whole-cent string of at most 15 digits');return v;};
export function supplementData(input:unknown){
 exact(input,['title','reference','description','requestedCents','responseCents','status','observedDate','notes']);const d=input as V;
 const date=field(d.observedDate,10);if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||date>new Date().toISOString().slice(0,10)))fail('INVALID_REQUEST',400,'A valid past or current observed date is required');
 if(!['draft','prepared','submitted','response_received','closed'].includes(d.status))fail('INVALID_REQUEST',400,'Invalid manually observed status');
 return {title:field(d.title,200,true),reference:field(d.reference,120),description:field(d.description,4000),requestedCents:cents(d.requestedCents),responseCents:d.responseCents===null?null:cents(d.responseCents),status:d.status,observedDate:date,notes:field(d.notes,4000)};
}
const sourceFields=['branchId','claimRevision','claimSnapshot','claimVersionId','jobId'];
async function scheduler(c:PoolClient,ctx:RequestContext){await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);}
export async function supplementMember(c:PoolClient,ctx:RequestContext,grant:string,lock=true){requireGrant(ctx,'supplements:read');const now=await claimMember(c,ctx,grant,lock);requireGrant(now,'supplements:read');return now;}
export async function supplementClaim(c:PoolClient,ctx:RequestContext,claimId:string,grant:string,lock=true,allowInactive=false){
 const raw=(await c.query('SELECT * FROM roof_ops.insurance_claim WHERE id=$1',[id(claimId)])).rows[0];if(!raw)fail('NOT_FOUND',404,'Claim not found');const before=mapRow(raw) as V;
 const job=await claimJob(c,ctx,before.jobId,grant,lock,allowInactive);requireGrant(ctx,'supplements:read',job.branchId);
 const locked=(await c.query('SELECT * FROM roof_ops.insurance_claim WHERE id=$1'+(lock?' FOR SHARE':''),[before.id])).rows[0];if(!locked)fail('NOT_FOUND',404,'Claim not found');const claim=mapRow(locked) as V;
 if(claim.jobId!==job.id||claim.branchId!==job.branchId||['branchId','customerId','propertyId'].some(k=>claim.source?.[k]!==job[k])||claim.source?.revision>job.revision)bad();
 await claimRetained(c,claim);return {claim,job};
}
export async function supplementSource(c:PoolClient,r:V,claim:V){
 const s=r.source;if(!s||stableJSON(Object.keys(s).sort())!==stableJSON(sourceFields)||s.jobId!==r.jobId||s.branchId!==r.branchId||r.claimId!==claim.id||claim.jobId!==r.jobId||claim.branchId!==r.branchId||!Number.isSafeInteger(s.claimRevision)||s.claimRevision<1||s.claimRevision>claim.revision||typeof s.claimVersionId!=='string'||!uuidPattern.test(s.claimVersionId))bad();
 const v=(await c.query('SELECT * FROM roof_ops.insurance_claim_version WHERE id=$1 AND record_id=$2 AND number=$3',[s.claimVersionId,r.claimId,s.claimRevision])).rows[0];
 if(!v||proposalHash(v.snapshot)!==v.snapshot_sha256||stableJSON(v.snapshot)!==stableJSON(s.claimSnapshot)||v.snapshot?.id!==r.claimId||v.snapshot?.revision!==s.claimRevision||v.snapshot?.jobId!==r.jobId||v.snapshot?.branchId!==r.branchId)bad();
 // Each source version must be backed by the original immutable claim command.
 const cmd=(await c.query("SELECT * FROM roof_ops.insurance_claim_command WHERE record_id=$1 AND response->>'versionId'=$2",[r.claimId,v.id])).rows;
 const p=v.action==='create'?{jobId:v.snapshot.jobId,jobRevision:v.snapshot.source.revision,data:v.snapshot.data}:{data:v.snapshot.data};
 if(cmd.length!==1||cmd[0].subject!==v.actor||cmd[0].request_hash!==proposalHash({action:v.action,recordId:v.action==='create'?null:r.claimId,expected:v.action==='create'?null:v.number-1,p})||stableJSON(cmd[0].response?.record)!==stableJSON(v.snapshot)||v.action!==(v.number===1?'create':'update'))bad();
 return claim.revision!==s.claimRevision;
}
export async function supplementVersion(c:PoolClient,r:V,v:V){
 const s=v.snapshot;if(v.record_id!==r.id||v.action!==(v.number===1?'create':'update')||!s||s.id!==r.id||s.revision!==v.number||s.tenantId!==r.tenantId||s.entityId!==r.entityId||s.claimId!==r.claimId||s.jobId!==r.jobId||s.branchId!==r.branchId||s.createdBy!==r.createdBy||s.createdAt!==r.createdAt||stableJSON(s.source)!==stableJSON(r.source)||proposalHash(s)!==v.snapshot_sha256||v.number===1&&v.actor!==r.createdBy)bad();
 try{if(stableJSON(supplementData(s.data))!==stableJSON(s.data))bad();}catch{bad();}
 const proof=(await c.query("SELECT * FROM roof_ops.insurance_supplement_command WHERE record_id=$1 AND response->>'versionId'=$2 LIMIT 2",[r.id,v.id])).rows;
 const p=v.action==='create'?{claimId:s.claimId,claimRevision:s.source.claimRevision,data:s.data}:{data:s.data};
 const hash=proposalHash({action:v.action,recordId:v.action==='create'?null:r.id,expected:v.action==='create'?null:v.number-1,p});
 if(proof.length!==1||proof[0].subject!==v.actor||proof[0].request_hash!==hash||stableJSON(proof[0].response?.record)!==stableJSON(s))bad();
}
export async function supplementRetained(c:PoolClient,r:V){
 const versions=(await c.query('SELECT * FROM roof_ops.insurance_supplement_version WHERE record_id=$1 AND number=ANY($2::int[]) ORDER BY number',[r.id,[1,r.revision]])).rows;
 const first=versions.find(v=>v.number===1),latest=versions.find(v=>v.number===r.revision);if(!first||!latest||latest.snapshot_sha256!==proposalHash(r)||stableJSON(latest.snapshot)!==stableJSON(r))bad();
 for(const v of versions)await supplementVersion(c,r,v);
 return latest;
}
async function row(c:PoolClient,ctx:RequestContext,recordId:string,grant:string,lock=true,allowInactive=false){
 const raw=(await c.query('SELECT * FROM roof_ops.insurance_supplement WHERE id=$1',[id(recordId)])).rows[0];if(!raw)fail('NOT_FOUND',404,'Supplement not found');const r=mapRow(raw) as V;
 const {claim,job}=await supplementClaim(c,ctx,r.claimId,grant,lock,allowInactive);
 const current=(await c.query('SELECT * FROM roof_ops.insurance_supplement WHERE id=$1'+(lock?' FOR SHARE':''),[r.id])).rows[0];if(!current)fail('NOT_FOUND',404,'Supplement not found');const locked=mapRow(current) as V;if(locked.claimId!==r.claimId)bad();const stale=await supplementSource(c,locked,claim);return {r:locked,claim,job,stale};
}
export async function supplementRead(pool:Pool,ctx:RequestContext,kind:'list'|'get'|'versions'|'queue',q:V={}){return withScope(pool,ctx,async c=>{
 const now=await supplementMember(c,ctx,'supplements:read');
 if(kind==='queue'){
  if(q.limit!==undefined&&typeof q.limit!=='string'&&typeof q.limit!=='number')fail('INVALID_REQUEST',400,'Limit must be 1 to 100');const limitText=q.limit===undefined?'100':String(q.limit);if(!/^[1-9]\d{0,2}$/.test(limitText))fail('INVALID_REQUEST',400,'Limit must be 1 to 100');const limit=Number(limitText);if(limit>100)fail('INVALID_REQUEST',400,'Limit must be 1 to 100');
  const after=q.cursor===undefined?null:id(q.cursor);
  // Tenant/entity RLS alone does not apply branch grants; constrain the initial
  // page before its lookahead and validate/lock every selected source below.
  // Do not lock supplement roots here: row() takes job/claim locks first.
  const rows=(await c.query(`SELECT s.id FROM roof_ops.insurance_supplement s JOIN roof_ops.branch b ON b.tenant_id=s.tenant_id AND b.entity_id=s.entity_id AND b.id=s.branch_id WHERE s.branch_id=ANY($1::uuid[]) AND b.disabled_at IS NULL AND ($2::uuid IS NULL OR s.id>$2) ORDER BY s.id LIMIT $3`,[now.branchIds,after,limit+1])).rows;
  const items:V[]=[];for(const raw of rows.slice(0,limit)){
   const {r,claim,job,stale}=await row(c,now,raw.id,'supplements:read');await supplementRetained(c,r);
   // claimJob obtains the job share lock after its initial full read. Fetch
   // display fields again while that lock is held, so a concurrent rename
   // cannot pair old labels with a newly locked revision.
   const display=await getRecord(c,now,'jobs',job.id) as V;
   if(['id','branchId','customerId','propertyId','revision','state'].some(k=>display[k]!==job[k]))bad();
   items.push({...r,sourceStale:stale,job:{id:display.id,number:display.number,name:display.name,state:display.state},claim:{id:claim.id,carrier:claim.data.carrier,claimReference:claim.data.claimReference}});
  }
  return {items,nextCursor:rows.length>limit?items.at(-1)!.id:null};
 }
 if(kind==='list'){
  const claimId=id(q.claimId),limit=Number(q.limit??100),after=q.afterId?id(q.afterId):null;if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('INVALID_REQUEST',400,'Limit must be 1 to 100');
  const {claim}=await supplementClaim(c,now,claimId,'supplements:read');const rows=(await c.query('SELECT * FROM roof_ops.insurance_supplement WHERE claim_id=$1 AND branch_id=$2 AND ($3::uuid IS NULL OR id>$3) ORDER BY id LIMIT $4 FOR SHARE',[claimId,claim.branchId,after,limit+1])).rows;
  const items:V[]=[];for(const raw of rows.slice(0,limit)){const r=mapRow(raw) as V;await supplementRetained(c,r);items.push({...r,sourceStale:await supplementSource(c,r,claim)});}return {items,nextCursor:rows.length>limit?items.at(-1)!.id:null};
 }
 const {r,stale}=await row(c,now,q.id,'supplements:read');await supplementRetained(c,r);if(kind==='get')return {...r,sha256:proposalHash(r),sourceStale:stale};
 const limit=Number(q.limit??100),after=Number(q.afterVersion??0);if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(after)||after<0)fail('INVALID_REQUEST',400,'Invalid history cursor');
 const rows=(await c.query('SELECT * FROM roof_ops.insurance_supplement_version WHERE record_id=$1 AND number>$2 ORDER BY number LIMIT $3',[r.id,after,limit+1])).rows,shown=rows.slice(0,limit);if(after<r.revision&&!shown.length)bad();
 for(const [i,v] of shown.entries()){if(v.number!==after+i+1||v.number>r.revision)bad();await supplementVersion(c,r,v);}
 const versions=shown.map(mapRow);return {versions,nextVersion:rows.length>limit?versions.at(-1)!.number:null};
});}
export async function supplementCommand(pool:Pool,ctx:RequestContext,action:'create'|'update',input:unknown,key:string,recordId?:string,expected?:number){
 if(!['create','update'].includes(action)||typeof key!=='string'||!key||key.trim()!==key||key.length>180||/[\x00-\x1f\x7f]/.test(key))fail('INVALID_REQUEST',400,'Valid action and idempotency key required');
 let p:V;if(action==='create'){exact(input,['claimId','claimRevision','data']);const v=input as V;if(!Number.isSafeInteger(v.claimRevision)||v.claimRevision<1)fail('INVALID_REQUEST',400,'Positive claim revision required');p={claimId:id(v.claimId),claimRevision:v.claimRevision,data:supplementData(v.data)};}
 else{recordId=id(recordId);if(!Number.isSafeInteger(expected)||expected!<1)fail('INVALID_REQUEST',400,'Positive supplement revision required');exact(input,['data']);p={data:supplementData((input as V).data)};}
 const hash=proposalHash({action,recordId:recordId??null,expected:expected??null,p});
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const now=await supplementMember(c,ctx,'supplements:write');await scheduler(c,now);
  const prior=(await c.query('SELECT * FROM roof_ops.insurance_supplement_command WHERE subject=$1 AND key=$2',[ctx.subject,key])).rows[0];
  if(prior){if(prior.request_hash!==hash)fail('IDEMPOTENCY_CONFLICT',409,'Key used for a different request');const {r,stale}=await row(c,now,prior.record_id,'supplements:write');await supplementRetained(c,r);const v=(await c.query('SELECT * FROM roof_ops.insurance_supplement_version WHERE id=$1',[prior.response?.versionId])).rows[0];if(!v||v.record_id!==r.id||v.actor!==ctx.subject||v.action!==action||v.number!==(action==='create'?1:expected!+1)||stableJSON(v.snapshot?.source)!==stableJSON(r.source)||stableJSON(v.snapshot?.data)!==stableJSON(p.data)||action==='create'&&(v.snapshot?.claimId!==p.claimId||v.snapshot?.source?.claimRevision!==p.claimRevision)||proposalHash(v.snapshot)!==v.snapshot_sha256||stableJSON(v.snapshot)!==stableJSON(prior.response.record))bad();return {result:{...prior.response,sourceStale:stale},replayed:true};}
  let r:V,stale=false;if(action==='create'){
   const {claim,job}=await supplementClaim(c,now,p.claimId,'supplements:write');if(claim.revision!==p.claimRevision)fail('REVISION_CONFLICT',409,'Claim changed; refresh and review');if(job.state==='archived')fail('JOB_ARCHIVED',409,'Archived jobs cannot accept supplement changes');
   const v=(await c.query('SELECT * FROM roof_ops.insurance_claim_version WHERE record_id=$1 AND number=$2',[claim.id,claim.revision])).rows[0];if(!v||stableJSON(v.snapshot)!==stableJSON(claim)||proposalHash(v.snapshot)!==v.snapshot_sha256)bad();
   const source={claimVersionId:v.id,claimRevision:claim.revision,jobId:job.id,branchId:job.branchId,claimSnapshot:v.snapshot},newId=randomUUID();
   await c.query('INSERT INTO roof_ops.insurance_supplement(tenant_id,entity_id,id,claim_id,job_id,branch_id,source,data,revision,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,1,$9)',[ctx.tenantId,ctx.entityId,newId,claim.id,job.id,job.branchId,source,p.data,ctx.subject]);r=(await row(c,now,newId,'supplements:write')).r;
  }else{
   const found=await row(c,now,recordId!,'supplements:write');r=found.r;stale=found.stale;await supplementRetained(c,r);if(found.job.state==='archived')fail('JOB_ARCHIVED',409,'Archived jobs cannot accept supplement changes');if(r.revision!==expected)fail('REVISION_CONFLICT',409,'Supplement changed; refresh and review');
   await c.query('UPDATE roof_ops.insurance_supplement SET data=$2,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[r.id,p.data]);r=(await row(c,now,r.id,'supplements:write')).r;
  }
  const versionId=randomUUID(),result={record:r,versionId};await c.query('INSERT INTO roof_ops.insurance_supplement_version(tenant_id,entity_id,id,record_id,number,action,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[ctx.tenantId,ctx.entityId,versionId,r.id,r.revision,action,ctx.subject,ctx.requestId,r,proposalHash(r)]);
  await c.query('INSERT INTO roof_ops.insurance_supplement_command(tenant_id,entity_id,subject,key,request_hash,record_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[ctx.tenantId,ctx.entityId,ctx.subject,key,hash,r.id,result]);return {result:{...result,sourceStale:stale},replayed:false};
 });}catch(e){if(attempt<2&&['40001','40P01'].includes((e as V).code))continue;throw safeDatabaseError(e);}
}


export {row as supplementRow};
