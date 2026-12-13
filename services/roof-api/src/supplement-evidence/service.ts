import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {getRecord,mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {supplementMember,supplementRow,supplementRetained,supplementVersion} from '../supplements/service.js';
type V=Record<string,any>;
const fail=(code:string,status:number,message:string):never=>{throw new ApiError(code,status,message);};
const bad=():never=>fail('EVIDENCE_INTEGRITY',503,'Evidence history is inconsistent');
const id=(v:unknown):string=>{if(typeof v!=='string'||!uuidPattern.test(v))return fail('INVALID_REQUEST',400,'UUID required');return v.toLowerCase();};
const exact=(v:unknown,keys:string[])=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))fail('INVALID_REQUEST',400,'Invalid evidence fields');};
const field=(v:unknown,max:number,required=false):string=>{if(typeof v!=='string'||v.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)||(required&&!v.trim()))return fail('INVALID_REQUEST',400,'Invalid evidence text');return v.trim();};
export function evidenceData(input:unknown){
 exact(input,['title','category','status','dueDate','notes',...(input&&typeof input==='object'&&Object.hasOwn(input,'assigneeId')?['assigneeId']:[])]);const d=input as V,date=field(d.dueDate,10);
 if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date))fail('INVALID_REQUEST',400,'A valid due date is required');
 if(!['needed','gathering','obtained','not_needed'].includes(d.status))fail('INVALID_REQUEST',400,'Invalid manually observed status');
 return {...(Object.hasOwn(d,'assigneeId')?{assigneeId:d.assigneeId===null?null:id(d.assigneeId)}:{}),title:field(d.title,200,true),category:field(d.category,120),status:d.status,dueDate:date,notes:field(d.notes,4000)};
}
async function scheduler(c:PoolClient,ctx:RequestContext){await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);}
const sourceFields=['branchId','claimId','jobId','supplementRevision','supplementSnapshot','supplementVersionId'];
export async function evidenceSource(c:PoolClient,r:V,supp:V){
 const s=r.source;if(!s||stableJSON(Object.keys(s).sort())!==stableJSON(sourceFields)||s.branchId!==r.branchId||s.jobId!==r.jobId||s.claimId!==r.claimId||r.supplementId!==supp.id||supp.claimId!==r.claimId||supp.jobId!==r.jobId||supp.branchId!==r.branchId||!Number.isSafeInteger(s.supplementRevision)||s.supplementRevision<1||s.supplementRevision>supp.revision||typeof s.supplementVersionId!=='string'||!uuidPattern.test(s.supplementVersionId))bad();
 const v=(await c.query('SELECT * FROM roof_ops.insurance_supplement_version WHERE id=$1 AND record_id=$2 AND number=$3',[s.supplementVersionId,r.supplementId,s.supplementRevision])).rows[0];
 if(!v||stableJSON(v.snapshot)!==stableJSON(s.supplementSnapshot)||v.snapshot?.id!==r.supplementId||v.snapshot?.revision!==s.supplementRevision||v.snapshot?.claimId!==r.claimId||v.snapshot?.jobId!==r.jobId||v.snapshot?.branchId!==r.branchId)bad();
 await supplementVersion(c,supp,v);return supp.revision!==s.supplementRevision;
}
export async function evidenceVersion(c:PoolClient,r:V,v:V){
 const s=v.snapshot;if(v.record_id!==r.id||v.action!==(v.number===1?'create':'update')||!s||s.id!==r.id||s.revision!==v.number||s.tenantId!==r.tenantId||s.entityId!==r.entityId||s.supplementId!==r.supplementId||s.claimId!==r.claimId||s.jobId!==r.jobId||s.branchId!==r.branchId||s.createdBy!==r.createdBy||s.createdAt!==r.createdAt||stableJSON(s.source)!==stableJSON(r.source)||proposalHash(s)!==v.snapshot_sha256||v.number===1&&v.actor!==r.createdBy)bad();
 try{if(stableJSON(evidenceData(s.data))!==stableJSON(s.data))bad();}catch{bad();}
 const proof=(await c.query("SELECT * FROM roof_ops.supplement_evidence_command WHERE record_id=$1 AND response->>'versionId'=$2 LIMIT 2",[r.id,v.id])).rows;
 const p=v.action==='create'?{supplementId:s.supplementId,supplementRevision:s.source.supplementRevision,data:s.data}:{data:s.data};
 const hash=proposalHash({action:v.action,recordId:v.action==='create'?null:r.id,expected:v.action==='create'?null:v.number-1,p});
 if(proof.length!==1||proof[0].subject!==v.actor||proof[0].request_hash!==hash||stableJSON(proof[0].response?.record)!==stableJSON(s))bad();
}
export async function evidenceRetained(c:PoolClient,r:V){
 const versions=(await c.query('SELECT * FROM roof_ops.supplement_evidence_version WHERE record_id=$1 AND number=ANY($2::int[]) ORDER BY number',[r.id,[1,r.revision]])).rows;
 const first=versions.find(v=>v.number===1),latest=versions.find(v=>v.number===r.revision);if(!first||!latest||latest.snapshot_sha256!==proposalHash(r)||stableJSON(latest.snapshot)!==stableJSON(r))bad();for(const v of versions)await evidenceVersion(c,r,v);
 return latest;
}
export async function evidenceRow(c:PoolClient,ctx:RequestContext,recordId:string,grant:string,lock=true,allowInactive=false){
 const raw=(await c.query('SELECT * FROM roof_ops.supplement_evidence WHERE id=$1',[id(recordId)])).rows[0];if(!raw)fail('NOT_FOUND',404,'Evidence item not found');const r=mapRow(raw) as V;
 const {r:supp,job,claim,stale:supplementStale}=await supplementRow(c,ctx,r.supplementId,grant,lock,allowInactive);await supplementRetained(c,supp);
 const current=(await c.query('SELECT * FROM roof_ops.supplement_evidence WHERE id=$1'+(lock?' FOR SHARE':''),[r.id])).rows[0];if(!current)fail('NOT_FOUND',404,'Evidence item not found');const locked=mapRow(current) as V;if(locked.supplementId!==r.supplementId)bad();const stale=await evidenceSource(c,locked,supp);return {r:locked,supp,job,claim,stale,supplementStale};
}
export async function evidenceRead(pool:Pool,ctx:RequestContext,kind:'list'|'get'|'versions'|'queue',q:V={}){return withScope(pool,ctx,async c=>{
 const now=await supplementMember(c,ctx,'supplements:read');
 if(kind==='queue'){
  if(q.mine!==undefined&&q.mine!=='1')fail('INVALID_REQUEST',400,'Invalid assignment filter');
  const statuses=['needed','gathering','obtained','not_needed'];
  if(q.status!==undefined&&(typeof q.status!=='string'||!statuses.includes(q.status)))fail('INVALID_REQUEST',400,'Invalid evidence status');
  if(q.through!==undefined&&(typeof q.through!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(q.through)||!Number.isFinite(Date.parse(q.through+'T00:00:00Z'))||new Date(q.through+'T00:00:00Z').toISOString().slice(0,10)!==q.through))fail('INVALID_REQUEST',400,'A valid follow-up date is required');
  if(q.limit!==undefined&&typeof q.limit!=='string'&&typeof q.limit!=='number')fail('INVALID_REQUEST',400,'Limit must be 1 to 100');
  const limitText=q.limit===undefined?'100':String(q.limit);if(!/^[1-9]\d{0,2}$/.test(limitText)||Number(limitText)>100)fail('INVALID_REQUEST',400,'Limit must be 1 to 100');
  const limit=Number(limitText),after=q.cursor===undefined?null:id(q.cursor),status=q.status??null,through=q.through??null;
  // Limit only after branch and user-selected filters; revalidate mutable fields
  // after taking the established job/claim/supplement/evidence locks.
  const rows=(await c.query(`SELECT e.id FROM roof_ops.supplement_evidence e JOIN roof_ops.branch b ON b.tenant_id=e.tenant_id AND b.entity_id=e.entity_id AND b.id=e.branch_id WHERE e.branch_id=ANY($1::uuid[]) AND b.disabled_at IS NULL AND ($2::uuid IS NULL OR e.id>$2) AND ($3::text IS NULL OR e.data->>'status'=$3) AND ($4::text IS NULL OR (e.data->>'dueDate'<>'' AND e.data->>'dueDate'<=$4)) AND ($6::text IS NULL OR (e.data->>'assigneeId'=$6 AND e.data->>'status' IN ('needed','gathering'))) ORDER BY e.id LIMIT $5`,[now.branchIds,after,status,through,limit+1,q.mine?now.subject:null])).rows;
  const items:V[]=[];for(const raw of rows.slice(0,limit)){
   const {r,supp,job,claim,stale,supplementStale}=await evidenceRow(c,now,raw.id,'supplements:read');await evidenceRetained(c,r);
   if(q.mine&&(r.data.assigneeId!==now.subject||!['needed','gathering'].includes(r.data.status))||status!==null&&r.data.status!==status||through!==null&&(!r.data.dueDate||r.data.dueDate>through))fail('QUEUE_CHANGED',409,'An evidence item changed while the queue was loading; refresh and try again');
   const display=await getRecord(c,now,'jobs',job.id) as V;if(['id','branchId','customerId','propertyId','revision','state'].some(k=>display[k]!==job[k]))bad();
   items.push({...r,sourceStale:stale,job:{id:display.id,number:display.number,name:display.name,state:display.state},claim:{id:claim.id,carrier:claim.data.carrier,claimReference:claim.data.claimReference},supplement:{id:supp.id,title:supp.data.title,revision:supp.revision,sourceStale:supplementStale}});
  }
  return {items,nextCursor:rows.length>limit?items.at(-1)!.id:null};
 }
 if(kind==='list'){
  const supplementId=id(q.supplementId),limit=Number(q.limit??100),after=q.afterId?id(q.afterId):null;if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('INVALID_REQUEST',400,'Limit must be 1 to 100');
  const {r:supp}=await supplementRow(c,now,supplementId,'supplements:read');await supplementRetained(c,supp);
  const rows=(await c.query('SELECT * FROM roof_ops.supplement_evidence WHERE supplement_id=$1 AND branch_id=$2 AND ($3::uuid IS NULL OR id>$3) ORDER BY id LIMIT $4 FOR SHARE',[supplementId,supp.branchId,after,limit+1])).rows;
  const items:V[]=[];for(const raw of rows.slice(0,limit)){const r=mapRow(raw) as V;await evidenceRetained(c,r);items.push({...r,sourceStale:await evidenceSource(c,r,supp)});}return {items,nextCursor:rows.length>limit?items.at(-1)!.id:null};
 }
 const {r,stale}=await evidenceRow(c,now,q.id,'supplements:read');await evidenceRetained(c,r);if(kind==='get')return {...r,sha256:proposalHash(r),sourceStale:stale};
 const limit=Number(q.limit??100),after=Number(q.afterVersion??0);if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(after)||after<0)fail('INVALID_REQUEST',400,'Invalid history cursor');
 const rows=(await c.query('SELECT * FROM roof_ops.supplement_evidence_version WHERE record_id=$1 AND number>$2 ORDER BY number LIMIT $3',[r.id,after,limit+1])).rows,shown=rows.slice(0,limit);if(after<r.revision&&!shown.length)bad();for(const [i,v] of shown.entries()){if(v.number!==after+i+1||v.number>r.revision)bad();await evidenceVersion(c,r,v);}const versions=shown.map(mapRow);return {versions,nextVersion:rows.length>limit?versions.at(-1)!.number:null};
});}
export async function evidenceCommand(pool:Pool,ctx:RequestContext,action:'create'|'update',input:unknown,key:string,recordId?:string,expected?:number){
 if(!['create','update'].includes(action)||typeof key!=='string'||!key||key.trim()!==key||key.length>180||/[\x00-\x1f\x7f]/.test(key))fail('INVALID_REQUEST',400,'Valid action and idempotency key required');
 let p:V;if(action==='create'){exact(input,['supplementId','supplementRevision','data']);const v=input as V;if(!Number.isSafeInteger(v.supplementRevision)||v.supplementRevision<1)fail('INVALID_REQUEST',400,'Positive supplement revision required');p={supplementId:id(v.supplementId),supplementRevision:v.supplementRevision,data:evidenceData(v.data)};}else{recordId=id(recordId);if(!Number.isSafeInteger(expected)||expected!<1)fail('INVALID_REQUEST',400,'Positive evidence revision required');exact(input,['data']);p={data:evidenceData((input as V).data)};}
 const hash=proposalHash({action,recordId:recordId??null,expected:expected??null,p});
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const now=await supplementMember(c,ctx,'supplements:write');await scheduler(c,now);
  const prior=(await c.query('SELECT * FROM roof_ops.supplement_evidence_command WHERE subject=$1 AND key=$2',[ctx.subject,key])).rows[0];
  if(prior){if(prior.request_hash!==hash)fail('IDEMPOTENCY_CONFLICT',409,'Key used for a different request');const {r,stale}=await evidenceRow(c,now,prior.record_id,'supplements:write');await evidenceRetained(c,r);const v=(await c.query('SELECT * FROM roof_ops.supplement_evidence_version WHERE id=$1',[prior.response?.versionId])).rows[0];if(!v||v.record_id!==r.id||v.actor!==ctx.subject||v.action!==action||v.number!==(action==='create'?1:expected!+1)||stableJSON(v.snapshot?.source)!==stableJSON(r.source)||stableJSON(v.snapshot?.data)!==stableJSON(p.data)||action==='create'&&(v.snapshot?.supplementId!==p.supplementId||v.snapshot?.source?.supplementRevision!==p.supplementRevision)||proposalHash(v.snapshot)!==v.snapshot_sha256||stableJSON(v.snapshot)!==stableJSON(prior.response.record))bad();return {result:{...prior.response,sourceStale:stale},replayed:true};}
  let r:V,stale=false;if(action==='create'){
   if(p.data.assigneeId&&p.data.assigneeId!==now.subject)fail('FORBIDDEN',403,'Claim follow-up for your own account.');
   const {r:supp,job}=await supplementRow(c,now,p.supplementId,'supplements:write');await supplementRetained(c,supp);if(supp.revision!==p.supplementRevision)fail('REVISION_CONFLICT',409,'Supplement changed; refresh and review');if(job.state==='archived')fail('JOB_ARCHIVED',409,'Archived jobs cannot accept evidence changes');
   const v=(await c.query('SELECT * FROM roof_ops.insurance_supplement_version WHERE record_id=$1 AND number=$2',[supp.id,supp.revision])).rows[0];if(!v||stableJSON(v.snapshot)!==stableJSON(supp)||proposalHash(v.snapshot)!==v.snapshot_sha256)bad();await supplementVersion(c,supp,v);
   const source={supplementVersionId:v.id,supplementRevision:supp.revision,supplementSnapshot:v.snapshot,claimId:supp.claimId,jobId:supp.jobId,branchId:supp.branchId},newId=randomUUID();
   await c.query('INSERT INTO roof_ops.supplement_evidence(tenant_id,entity_id,id,supplement_id,claim_id,job_id,branch_id,source,data,revision,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,1,$10)',[ctx.tenantId,ctx.entityId,newId,supp.id,supp.claimId,supp.jobId,supp.branchId,source,p.data,ctx.subject]);r=(await evidenceRow(c,now,newId,'supplements:write')).r;
  }else{const found=await evidenceRow(c,now,recordId!,'supplements:write');r=found.r;stale=found.stale;await evidenceRetained(c,r);if(found.job.state==='archived')fail('JOB_ARCHIVED',409,'Archived jobs cannot accept evidence changes');if(r.revision!==expected)fail('REVISION_CONFLICT',409,'Evidence changed; refresh and review');if((r.data.assigneeId??null)!==(p.data.assigneeId??null)){
    if(!Object.hasOwn(p.data,'assigneeId')||p.data.assigneeId&&p.data.assigneeId!==now.subject)fail('REVISION_CONFLICT',409,'Reload the current follow-up owner.');
    if(r.data.assigneeId&&r.data.assigneeId!==now.subject){const active=(await c.query('SELECT id FROM roof_ops.identity_member WHERE id=$1 AND disabled_at IS NULL AND $2=ANY(branch_ids) AND tenant_id=$3 AND entity_id=$4',[r.data.assigneeId,r.branchId,now.tenantId,now.entityId])).rowCount;if(active)fail('REVISION_CONFLICT',409,'Another active person owns this follow-up.');}
   }await c.query('UPDATE roof_ops.supplement_evidence SET data=$2,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[r.id,p.data]);r=(await evidenceRow(c,now,r.id,'supplements:write')).r;}
  const versionId=randomUUID(),result={record:r,versionId};await c.query('INSERT INTO roof_ops.supplement_evidence_version(tenant_id,entity_id,id,record_id,number,action,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[ctx.tenantId,ctx.entityId,versionId,r.id,r.revision,action,ctx.subject,ctx.requestId,r,proposalHash(r)]);
  await c.query('INSERT INTO roof_ops.supplement_evidence_command(tenant_id,entity_id,subject,key,request_hash,record_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[ctx.tenantId,ctx.entityId,ctx.subject,key,hash,r.id,result]);return {result:{...result,sourceStale:stale},replayed:false};
 });}catch(e){if(attempt<2&&['40001','40P01'].includes((e as V).code))continue;throw safeDatabaseError(e);}
}
