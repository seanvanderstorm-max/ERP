/**
 * UNREGISTERED DEVELOPMENT DRAFT. The corresponding 051 SQL is parked outside
 * the active migrations. No API, external send, accounting posting or legal
 * approval is enabled. This is not ready for production until source lineage,
 * authorization, recovery and concurrent execution are independently tested.
 */
import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {prepareCommercialSchedule} from './schedule-review.js';

type V=Record<string,any>;
const bad=():never=>{throw new ApiError('COMMERCIAL_SCHEDULE_INTEGRITY',503,'Commercial schedule evidence could not be verified');};
const fail=(code:string,status:number,message:string):never=>{throw new ApiError(code,status,message);};
const id=(v:unknown):string=>typeof v==='string'&&uuidPattern.test(v)?v.toLowerCase():fail('INVALID_REQUEST',400,'Valid UUID required');
const exact=(v:unknown,keys:string[])=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))fail('INVALID_REQUEST',400,'Invalid schedule command');};
const validReceipt=(v:unknown):boolean=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')==='record,versionId'&&typeof (v as V).versionId==='string'&&uuidPattern.test((v as V).versionId);
const readGrants=['jobs:read','customers:read','properties:read','inspections:read','estimates:read','proposals:read','deliveries:read','contracts:read','commercial-schedules:read'];
const actionGrant={create:'commercial-schedules:write',submit:'commercial-schedules:submit',review:'commercial-schedules:review'} as const;

async function member(c:PoolClient,ctx:RequestContext,grant:string){
 for(const g of [...readGrants,grant])requireGrant(ctx,g);id(ctx.subject);
 const m=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
 if(!m||!Array.isArray(m.grants)||!Array.isArray(m.branch_ids))fail('FORBIDDEN',403,'Current membership required');
 const now={...ctx,branchIds:ctx.branchIds.filter(x=>m.branch_ids.includes(x)),grants:ctx.grants.filter(x=>m.grants.includes(x))};
 for(const g of [...readGrants,grant])requireGrant(now,g);return now;
}

/** Verify selected synthetic handoff and accepted source version under locks. */
async function source(c:PoolClient,ctx:RequestContext,schedule:V,grant:string){
 const input=schedule?.source;if(!input||typeof input!=='object')bad();
 const contractId=id(input.contractId),jobId=id(input.jobId),branchId=id(input.branchId),versionId=id(input.contractVersionId);
 requireGrant(ctx,grant,branchId);if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branchId])).rowCount)fail('NOT_FOUND',404,'Contract source unavailable');
 const raw=(await c.query('SELECT * FROM roof_ops.contract WHERE id=$1 AND branch_id=$2 FOR SHARE',[contractId,branchId])).rows[0];
 const jobRaw=(await c.query('SELECT * FROM roof_ops.job WHERE id=$1 AND branch_id=$2 FOR SHARE',[jobId,branchId])).rows[0];
 if(!raw||!jobRaw)fail('NOT_FOUND',404,'Contract source unavailable');
 const r=mapRow(raw) as V,j=mapRow(jobRaw) as V;
 if(r.state!=='converted'||r.mode!=='synthetic'||r.legalAccepted!==false||r.jobId!==jobId||j.id!==jobId||j.branchId!==branchId||j.customerId!==r.customerId||j.propertyId!==r.propertyId||j.state==='archived')fail('SOURCE_CONFLICT',409,'Current synthetic contract and job source required');
 // Conversion and version rows are append-only for the runtime role. The
 // current contract root is already locked above; immutable history does not
 // have UPDATE privileges and therefore cannot be selected FOR SHARE.
 const cv=(await c.query('SELECT * FROM roof_ops.contract_conversion WHERE contract_id=$1 AND job_id=$2',[contractId,jobId])).rows[0];
 const version=(await c.query('SELECT * FROM roof_ops.contract_version WHERE id=$1 AND contract_id=$2',[versionId,contractId])).rows[0];
 const converted=(await c.query('SELECT * FROM roof_ops.contract_version WHERE contract_id=$1 AND number=$2',[contractId,r.revision])).rows[0];
 if(!cv||!version||version.action!=='accept'||version.number!==cv.contract_revision||version.snapshot_sha256!==input.contractSnapshotSha256||proposalHash(version.snapshot)!==version.snapshot_sha256)fail('SOURCE_CONFLICT',409,'Pinned accepted synthetic version is unavailable');
 const accepted=version.snapshot,snapshot=cv.snapshot;
 if(!converted||converted.action!=='convert'||converted.number!==cv.contract_revision+1||r.revision!==converted.number||proposalHash(converted.snapshot)!==converted.snapshot_sha256||stableJSON(converted.snapshot)!==stableJSON(r)||
    !accepted||accepted.id!==r.id||accepted.state!=='accepted'||accepted.revision!==cv.contract_revision||accepted.branchId!==r.branchId||accepted.customerId!==r.customerId||accepted.propertyId!==r.propertyId||accepted.mode!=='synthetic'||accepted.legalAccepted!==false||stableJSON(accepted.sourceSnapshot)!==stableJSON(r.sourceSnapshot)||accepted.sourceVersionId!==r.sourceVersionId||accepted.sourceSha256!==r.sourceSha256||
    !snapshot||proposalHash(snapshot)!==cv.snapshot_sha256||snapshot.mode!=='synthetic'||snapshot.legalAccepted!==false||snapshot.financialEffect!=='none'||snapshot.contractId!==r.id||snapshot.contractRevision!==cv.contract_revision||snapshot.job?.id!==j.id||snapshot.job?.branchId!==j.branchId||snapshot.job?.customerId!==j.customerId||snapshot.job?.propertyId!==j.propertyId||
    snapshot.artifactSha256!==accepted.sourceSnapshot?.delivery?.artifactSha256||stableJSON(snapshot.handoff)!==stableJSON(r.handoff)||stableJSON(accepted.handoff)!==stableJSON(r.handoff)||snapshot.handoffSha256!==r.handoffSha256||accepted.handoffSha256!==r.handoffSha256||proposalHash(r.handoff)!==r.handoffSha256)bad();
 const price=r.handoff?.contractPrice;
 if(r.handoff?.currency!=='USD'||!price||!['netSalesCents','taxCents','totalCents'].every(k=>typeof price[k]==='string'&&/^(0|[1-9]\d{0,17})$/.test(price[k]))||BigInt(price.netSalesCents)+BigInt(price.taxCents)!==BigInt(price.totalCents))bad();
 // The basis is explicit and version-pinned; it is not an approved tax or
 // revenue policy. Never treat a caller-declared total as contractual proof.
 if(!['net_sales','total_with_tax'].includes(schedule.contractAmountBasis))bad();
 const expectedAmount=schedule.contractAmountBasis==='net_sales'?price.netSalesCents:price.totalCents;
 if(schedule.declaredContractCents!==expectedAmount)fail('SOURCE_CONFLICT',409,'Schedule total does not match the selected synthetic contract amount');
 return {contract:r,job:j,versionId:version.id,versionSha256:version.snapshot_sha256};
}

async function row(c:PoolClient,recordId:string,branchIds:readonly string[],lock=false){
 const r=(await c.query('SELECT * FROM roof_ops.commercial_schedule WHERE id=$1 AND branch_id=ANY($2::uuid[])'+(lock?' FOR UPDATE':''),[id(recordId),branchIds])).rows[0];
 if(!r)fail('NOT_FOUND',404,'Commercial schedule unavailable');return mapRow(r) as V;
}

async function retained(c:PoolClient,r:V){
 const history=(await c.query('SELECT * FROM roof_ops.commercial_schedule_version WHERE record_id=$1 ORDER BY number',[r.id])).rows;
 if(history.length!==r.revision||!history.length)bad();
 for(const [i,v] of history.entries()){
  const s=v.snapshot,previous=i?history[i-1]!.snapshot:null;
  if(v.number!==i+1||!s||s.id!==r.id||s.revision!==v.number||s.tenantId!==r.tenantId||s.entityId!==r.entityId||s.contractId!==r.contractId||s.contractVersionId!==r.contractVersionId||s.jobId!==r.jobId||s.branchId!==r.branchId||s.customerId!==r.customerId||s.propertyId!==r.propertyId||s.sourceSha256!==r.sourceSha256||proposalHash(s)!==v.snapshot_sha256||!['create','submit','review'].includes(v.action)||i===0&&v.action!=='create'||i>0&&v.action==='create')bad();
  if(typeof v.reason!=='string'||i===0&&(v.reason!==''||s.state!=='draft'||s.preparedBy!==v.actor||s.reviewedBy!==null||s.reviewNote!=='')||i>0&&(!previous||stableJSON(s.data)!==stableJSON(previous.data)||s.preparedBy!==previous.preparedBy)||v.action==='submit'&&(previous?.state!=='draft'||s.state!=='in_review'||s.reviewedBy!==null||s.reviewNote!==''||!v.reason.trim())||v.action==='review'&&(previous?.state!=='in_review'||s.state!=='reviewed'||s.reviewedBy!==v.actor||s.reviewedBy===s.preparedBy||s.reviewNote!==v.reason||!v.reason.trim()))bad();
  const receipts=(await c.query("SELECT * FROM roof_ops.commercial_schedule_command WHERE record_id=$1 AND response->>'versionId'=$2 LIMIT 2",[r.id,v.id])).rows;
  const payload=v.action==='create'?{schedule:s.data?.schedule}:{sha256:proposalHash(previous),reason:v.reason};
  const commandHash=proposalHash({action:v.action,recordId:v.action==='create'?null:r.id,expected:v.action==='create'?null:v.number-1,p:payload});
  if(receipts.length!==1||!validReceipt(receipts[0].response)||receipts[0].subject!==v.actor||receipts[0].request_hash!==commandHash||stableJSON(receipts[0].response.record)!==stableJSON(s))bad();
 }
 if(stableJSON(history.at(-1)!.snapshot)!==stableJSON(r))bad();
 const prepared=prepareCommercialSchedule(r.data?.schedule);
 if(stableJSON(prepared.candidate)!==stableJSON(r.data)||prepared.candidate.schedule.source.contractId!==r.contractId||prepared.candidate.schedule.source.contractVersionId!==r.contractVersionId||prepared.candidate.schedule.source.contractSnapshotSha256!==r.sourceSha256)bad();
 return history;
}

/** Read selected schedule; this draft is unregistered and has no external API. */
export async function commercialScheduleReadDraft(pool:Pool,ctx:RequestContext,recordId:string){
 try{return await withScope(pool,ctx,async c=>{
  // Hold the root while reading immutable history so a concurrent transition
  // cannot mix a previous root with a newer retained version. Commands lock
  // this same root before checking their sources and history.
  const now=await member(c,ctx,'commercial-schedules:read'),r=await row(c,recordId,now.branchIds,true);
  requireGrant(now,'commercial-schedules:read',r.branchId);await source(c,now,r.data?.schedule,'commercial-schedules:read');await retained(c,r);
  return {...r,sha256:proposalHash(r),financialEffect:'none',postingAuthorized:false};
 });}catch(e){throw safeDatabaseError(e);}
}

/** Scoped internal preparation only; no application, invoice, recognition or cash. */
export async function commercialScheduleCommandDraft(pool:Pool,ctx:RequestContext,action:'create'|'submit'|'review',input:unknown,key:string,recordId?:string,expected?:number){
 if(!['create','submit','review'].includes(action)||typeof key!=='string'||!key||key.trim()!==key||key.length>180||/[\x00-\x1f\x7f]/.test(key))fail('INVALID_REQUEST',400,'Valid action and command key required');
 let p:V;
 if(action==='create'){
  exact(input,['schedule']);let built:ReturnType<typeof prepareCommercialSchedule>;
  try{built=prepareCommercialSchedule((input as V).schedule);}catch{return fail('INVALID_REQUEST',400,'Valid declared schedule required');}
  p={schedule:built.candidate.schedule};
 }else{
  recordId=id(recordId);if(!Number.isSafeInteger(expected)||expected!<1)fail('INVALID_REQUEST',400,'Positive revision required');
  exact(input,['sha256','reason']);const v=input as V;
  if(typeof v.sha256!=='string'||!/^[a-f0-9]{64}$/.test(v.sha256)||typeof v.reason!=='string'||!v.reason.trim()||v.reason.length>2000||/[\x00-\x1f\x7f]/.test(v.reason))fail('INVALID_REQUEST',400,'Exact reviewed hash and reason required');
  p={sha256:v.sha256,reason:v.reason.trim()};
 }
 const actor=id(ctx.subject),hash=proposalHash({action,recordId:recordId??null,expected:expected??null,p});
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const grant=actionGrant[action],now=await member(c,ctx,grant);
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
  const prior=(await c.query('SELECT * FROM roof_ops.commercial_schedule_command WHERE subject=$1 AND key=$2',[actor,key])).rows[0];
  if(prior){
   if(prior.request_hash!==hash)fail('IDEMPOTENCY_CONFLICT',409,'Key used for a different command');
   if(!validReceipt(prior.response))bad();const r=await row(c,prior.record_id,now.branchIds);requireGrant(now,grant,r.branchId);await source(c,now,r.data?.schedule,grant);await retained(c,r);
   const v=(await c.query('SELECT * FROM roof_ops.commercial_schedule_version WHERE id=$1',[prior.response.versionId])).rows[0];
   if(!v||v.record_id!==r.id||v.actor!==actor||v.action!==action||v.number!==(action==='create'?1:expected!+1)||proposalHash(v.snapshot)!==v.snapshot_sha256||stableJSON(v.snapshot)!==stableJSON(prior.response.record))bad();
   return {result:prior.response,replayed:true};
  }
  let r:V;
  if(action==='create'){
   const built=prepareCommercialSchedule(p.schedule),src=await source(c,now,built.candidate.schedule,grant),rid=randomUUID();
   await c.query("INSERT INTO roof_ops.commercial_schedule(tenant_id,entity_id,id,contract_id,contract_version_id,job_id,branch_id,customer_id,property_id,source_sha256,state,data,prepared_by,revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'draft',$11,$12,1)",[ctx.tenantId,ctx.entityId,rid,src.contract.id,src.versionId,src.job.id,src.job.branchId,src.job.customerId,src.job.propertyId,src.versionSha256,built.candidate,actor]);r=await row(c,rid,now.branchIds);
  }else{
   r=await row(c,recordId!,now.branchIds,true);requireGrant(now,grant,r.branchId);await source(c,now,r.data?.schedule,grant);await retained(c,r);
   if(r.revision!==expected)fail('REVISION_CONFLICT',409,'Schedule changed; refresh and review');
   if(proposalHash(r)!==p.sha256)fail('PREVIEW_CONFLICT',409,'Review the exact current schedule');
   if(action==='submit'&&r.state!=='draft'||action==='review'&&r.state!=='in_review')fail('INVALID_STATE',409,'Schedule is not ready for this action');
   if(action==='review'&&r.preparedBy===actor)fail('SEPARATE_REVIEWER_REQUIRED',403,'A different permitted user must review');
   await c.query('UPDATE roof_ops.commercial_schedule SET state=$2,reviewed_by=$3,review_note=$4,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[r.id,action==='submit'?'in_review':'reviewed',action==='review'?actor:null,action==='review'?p.reason:'']);r=await row(c,r.id,now.branchIds);
  }
  const versionId=randomUUID(),result={record:r,versionId};
  await c.query('INSERT INTO roof_ops.commercial_schedule_version(tenant_id,entity_id,id,record_id,number,action,reason,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[ctx.tenantId,ctx.entityId,versionId,r.id,r.revision,action,action==='create'?'':p.reason,actor,ctx.requestId,r,proposalHash(r)]);
  await c.query('INSERT INTO roof_ops.commercial_schedule_command(tenant_id,entity_id,subject,key,request_hash,record_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[ctx.tenantId,ctx.entityId,actor,key,hash,r.id,result]);return {result,replayed:false};
 });}catch(e){if(attempt<2&&['40001','40P01'].includes((e as V).code))continue;throw safeDatabaseError(e);}
}
