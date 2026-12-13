import {createHash,randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {assertContext,requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {recordKind,validateCreate,type RecordKind} from '../domain/records.js';
import {insertRecord} from '../records/repository.js';
import {appendAudit} from '../audit/append.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';

const invalid=():never=>{throw new ApiError('INVALID_REQUEST',400,'Invalid bulk import request');};
const reservedSubject='__roofus_bulk_import_v1__';
const reviewedKind='bulk-reviewed-properties-v1';
const reviewedJobKind='bulk-reviewed-jobs-v1';
const plannedPropertyKind='bulk-planned-properties-v1';
const plannedPropertyChunkKind='bulk-planned-properties-chunk-v1';
const plannedJobKind='bulk-planned-jobs-v1';
const plannedJobChunkKind='bulk-planned-jobs-chunk-v1';
type Payload={kind:RecordKind;fileSha256:string;chunkIndex:number;rows:Record<string,unknown>[]};
type Mapping={sourceId:string;destinationId:string};
type MappedPayload={kind:RecordKind;fileSha256:string;chunkIndex:number;rows:{sourceId:string;record:Record<string,unknown>}[]};
function normalize(input:unknown):Payload{
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='chunkIndex,fileSha256,kind,rows')return invalid();
 const p=input as Record<string,unknown>,kind=recordKind(p.kind);
 if(typeof p.fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(p.fileSha256)||!Number.isSafeInteger(p.chunkIndex)||Number(p.chunkIndex)<0||Number(p.chunkIndex)>1000000||!Array.isArray(p.rows)||p.rows.length<1||p.rows.length>100)return invalid();
 const rows=p.rows.map(row=>Object.fromEntries(Object.entries(validateCreate(kind,row)).sort(([a],[b])=>a.localeCompare(b))));
 if(kind==='jobs'&&rows.some(row=>row.state!=='draft'))throw new ApiError('INVALID_REQUEST',400,'Bulk-imported jobs must start in draft');
 return {kind,fileSha256:p.fileSha256,chunkIndex:Number(p.chunkIndex),rows};
}

function normalizeMapped(input:unknown):MappedPayload{
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='chunkIndex,fileSha256,kind,rows')return invalid();
 const p=input as Record<string,unknown>,kind=recordKind(p.kind);
 if(typeof p.fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(p.fileSha256)||!Number.isSafeInteger(p.chunkIndex)||Number(p.chunkIndex)<0||Number(p.chunkIndex)>=10000||!Array.isArray(p.rows)||p.rows.length<1||p.rows.length>100)return invalid();
 const ids=new Set<string>();
 const rows=p.rows.map(value=>{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='record,sourceId')return invalid();
  const row=value as Record<string,unknown>,id=row.sourceId;
  if(typeof id!=='string'||!id.trim()||id.length>512||!(id as string&{isWellFormed():boolean}).isWellFormed()||id.includes('\0')||ids.has(id))return invalid();
  ids.add(id);
  const record=Object.fromEntries(Object.entries(validateCreate(kind,row.record)).sort(([a],[b])=>a.localeCompare(b)));
  if(kind==='jobs'&&record.state!=='draft')throw new ApiError('INVALID_REQUEST',400,'Bulk-imported jobs must start in draft');
  return {sourceId:id,record};
 });
 return {kind,fileSha256:p.fileSha256,chunkIndex:Number(p.chunkIndex),rows};
}

/** Independently atomic, replay-safe chunks; no automatic matching or updates. */
async function runImport(pool:Pool,ctx:RequestContext,p:Payload|MappedPayload,mapped:boolean){
 assertContext(ctx);requireGrant(ctx,p.kind+':read');requireGrant(ctx,p.kind+':create');
 if(!uuidPattern.test(ctx.subject))throw new ApiError('FORBIDDEN',403,'Current membership required');
 // Preserve the v1 hash byte-for-byte for existing count-only receipts.
 const requestHash=createHash('sha256').update(JSON.stringify(mapped?{mode:'mapped-v1',...p}:p)).digest('hex');
 const key=p.fileSha256+':'+p.chunkIndex,receiptKind='bulk-import-v1:'+p.kind;
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
  if(!member||!Array.isArray(member.grants)||!member.grants.includes(p.kind+':read')||!member.grants.includes(p.kind+':create')||!Array.isArray(member.branch_ids))throw new ApiError('FORBIDDEN',403,'Current membership required');
  const assigned=new Set((member.branch_ids as string[]).map(id=>id.toLowerCase()));
  const active=[...new Set(ctx.branchIds.map(id=>id.toLowerCase()).filter(id=>assigned.has(id)))].sort();
  if(!active.length)throw new ApiError('FORBIDDEN',403,'Current branch access required');
  for(const branch of active)if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branch])).rowCount)throw new ApiError('FORBIDDEN',403,'Active branch access required');
  const records=mapped?(p as MappedPayload).rows.map(row=>row.record):(p as Payload).rows;
  if(p.kind==='jobs')for(const branch of [...new Set(records.map(row=>String(row.branchId).toLowerCase()))].sort()){
   requireGrant(ctx,'jobs:create',branch);if(!assigned.has(branch))throw new ApiError('FORBIDDEN',403,'Current branch access required');
  }
  // One file-level lock prevents cross-chunk source-ID collisions and mixing
  // mapped/count-only modes, including concurrent submissions by other users.
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),reservedSubject,receiptKind,p.fileSha256])]);
  // A reviewed single-file import owns the entire property file, including
  // indices that were never submitted. Legacy modes must not mix with it.
  if(p.kind==='properties'||p.kind==='jobs'){
   const marker=p.kind==='properties'?reviewedKind:reviewedJobKind;
   const reviewed=await c.query('SELECT 1 FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5',[ctx.tenantId,ctx.entityId,reservedSubject,marker,p.fileSha256]);
   if(reviewed.rowCount)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file was previously submitted in a different import mode');
   if(p.kind==='properties'&&(await c.query('SELECT 1 FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5',[ctx.tenantId,ctx.entityId,reservedSubject,plannedPropertyKind,p.fileSha256])).rowCount)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file was previously submitted in a different import mode');
   if(p.kind==='jobs'&&(await c.query('SELECT 1 FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5',[ctx.tenantId,ctx.entityId,reservedSubject,plannedJobKind,p.fileSha256])).rowCount)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file was previously submitted in a different import mode');
  }
  const identity=[ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),reservedSubject,receiptKind,key];
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(identity)]);
  const prior=(await c.query('SELECT request_hash,response FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5',identity)).rows[0];
  if(prior){
   if(prior.request_hash!==requestHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file chunk was previously submitted with different values');
   if(!prior.response||prior.response.accepted!==p.rows.length)throw new ApiError('SERVICE_UNAVAILABLE',503,'Import receipt could not be verified');
   if(mapped){
    const mappings=prior.response.mappings as Mapping[];
    if(!Array.isArray(mappings)||mappings.length!==p.rows.length||mappings.some((m,i)=>!m||m.sourceId!==(p as MappedPayload).rows[i]!.sourceId||typeof m.destinationId!=='string'||!uuidPattern.test(m.destinationId)))throw new ApiError('SERVICE_UNAVAILABLE',503,'Import receipt could not be verified');
    const table={customers:'customer',properties:'property',jobs:'job'}[p.kind];
    // Do not expose stored identifiers after deletion, archival, disabling or
    // branch transfer beyond the requester's current, locked membership.
    const extra=p.kind==='jobs'?" AND branch_id=ANY($4::uuid[]) AND state <> 'archived'":p.kind==='customers'?' AND disabled_at IS NULL':'';
    const args:unknown[]=[ctx.tenantId,ctx.entityId,mappings.map(m=>m.destinationId)];if(p.kind==='jobs')args.push(active);
    const visible=await c.query(`SELECT id FROM roof_ops.${table} WHERE tenant_id=$1 AND entity_id=$2 AND id=ANY($3::uuid[])${extra} FOR SHARE`,args);
    if(visible.rowCount!==mappings.length)throw new ApiError('FORBIDDEN',403,'Imported records are no longer accessible');
    return {kind:p.kind,chunkIndex:p.chunkIndex,accepted:p.rows.length,replayed:true,mappings};
   }
   return {kind:p.kind,chunkIndex:p.chunkIndex,accepted:p.rows.length,replayed:true};
  }
  const fileReceipts=(await c.query('SELECT response FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key LIKE $5',[...identity.slice(0,4),p.fileSha256+':%'])).rows;
  if(fileReceipts.some(row=>Array.isArray(row.response?.mappings)!==mapped))throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file was previously submitted in a different import mode');
  if(mapped){
   const priorIds=new Set<string>();
   for(const receipt of fileReceipts){
    if(!Array.isArray(receipt.response.mappings))throw new ApiError('SERVICE_UNAVAILABLE',503,'Import receipt could not be verified');
    for(const entry of receipt.response.mappings){if(!entry||typeof entry.sourceId!=='string')throw new ApiError('SERVICE_UNAVAILABLE',503,'Import receipt could not be verified');priorIds.add(entry.sourceId);}
   }
   if((p as MappedPayload).rows.some(row=>priorIds.has(row.sourceId)))throw new ApiError('IDEMPOTENCY_CONFLICT',409,'A source ID was already used in another batch of this file');
  }
  const mappings:Mapping[]=[];
  for(let index=0;index<records.length;index++){const record=await insertRecord(c,ctx,p.kind,records[index]!);await appendAudit(c,ctx,{kind:p.kind,record,action:'create',commandId:randomUUID(),beforeRevision:null});if(mapped)mappings.push({sourceId:(p as MappedPayload).rows[index]!.sourceId,destinationId:record.id});}
  const response=mapped?{accepted:p.rows.length,mappings}:{accepted:p.rows.length};
  await c.query('INSERT INTO roof_ops.command_receipt(tenant_id,entity_id,subject,kind,key,request_hash,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...identity,requestHash,JSON.stringify(response)]);
  return mapped?{kind:p.kind,chunkIndex:p.chunkIndex,accepted:p.rows.length,replayed:false,mappings}:{kind:p.kind,chunkIndex:p.chunkIndex,accepted:p.rows.length,replayed:false};
 });}catch(error){const code=(error as {code?:string}).code;if(attempt<2&&(code==='40001'||code==='40P01'))continue;throw safeDatabaseError(error);}
}

/** Independently atomic, replay-safe count-only chunks. */
export async function bulkImport(pool:Pool,ctx:RequestContext,input:unknown){return runImport(pool,ctx,normalize(input),false);}
/** Explicit source IDs are retained only in scoped receipts for exact retries. */
export async function bulkImportMapped(pool:Pool,ctx:RequestContext,input:unknown){return runImport(pool,ctx,normalizeMapped(input),true);}

/** One complete reviewed property file per transaction; no partial batches. */
export async function bulkImportReviewedProperties(pool:Pool,ctx:RequestContext,input:unknown){
 assertContext(ctx);requireGrant(ctx,'customers:read');requireGrant(ctx,'properties:read');requireGrant(ctx,'properties:create');
 if(!uuidPattern.test(ctx.subject))throw new ApiError('FORBIDDEN',403,'Current membership required');
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='fileSha256,rows')return invalid();
 const p=input as Record<string,unknown>;
 if(typeof p.fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(p.fileSha256)||!Array.isArray(p.rows)||p.rows.length<1||p.rows.length>100)return invalid();
 const seen=new Set<string>();
 const rows=p.rows.map(value=>{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='record,sourceId')return invalid();
  const row=value as Record<string,unknown>,id=row.sourceId;
  if(typeof id!=='string'||!id.trim()||id.length>512||!(id as string&{isWellFormed():boolean}).isWellFormed()||id.includes('\0')||seen.has(id))return invalid();
  seen.add(id);
  const record=Object.fromEntries(Object.entries(validateCreate('properties',row.record)).sort(([a],[b])=>a.localeCompare(b)));
  return {sourceId:id,record};
 });
 const fileSha256=p.fileSha256,hash=createHash('sha256').update(JSON.stringify({mode:'reviewed-properties-v1',fileSha256,rows})).digest('hex');
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
  if(!member||!Array.isArray(member.grants)||!['customers:read','properties:read','properties:create'].every(g=>member.grants.includes(g))||!Array.isArray(member.branch_ids))throw new ApiError('FORBIDDEN',403,'Current membership required');
  const assigned=new Set((member.branch_ids as string[]).map(id=>id.toLowerCase()));
  const active=[...new Set(ctx.branchIds.map(id=>id.toLowerCase()).filter(id=>assigned.has(id)))].sort();
  if(!active.length)throw new ApiError('FORBIDDEN',403,'Current branch access required');
  for(const branch of active)if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branch])).rowCount)throw new ApiError('FORBIDDEN',403,'Active branch access required');
  const receiptKind='bulk-import-v1:properties';
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),reservedSubject,receiptKind,fileSha256])]);
  if((await c.query('SELECT 1 FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5',[ctx.tenantId,ctx.entityId,reservedSubject,plannedPropertyKind,fileSha256])).rowCount)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file was previously submitted in a different import mode');
  const identity=[ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),reservedSubject,reviewedKind,fileSha256];
  const prior=(await c.query('SELECT request_hash,response FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5',identity)).rows[0];
  if(prior){
   if(prior.request_hash!==hash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file was previously submitted with different values');
   const mappings=prior.response?.mappings as Mapping[];
   if(prior.response?.accepted!==rows.length||!Array.isArray(mappings)||mappings.length!==rows.length||mappings.some((m,i)=>!m||m.sourceId!==rows[i]!.sourceId||typeof m.destinationId!=='string'||!uuidPattern.test(m.destinationId))||new Set(mappings.map(m=>m.destinationId.toLowerCase())).size!==mappings.length)throw new ApiError('SERVICE_UNAVAILABLE',503,'Import receipt could not be verified');
   const visible=await c.query('SELECT p.id,p.customer_id FROM roof_ops.property p JOIN roof_ops.customer customer ON customer.tenant_id=p.tenant_id AND customer.entity_id=p.entity_id AND customer.id=p.customer_id WHERE p.tenant_id=$1 AND p.entity_id=$2 AND p.id=ANY($3::uuid[]) AND customer.disabled_at IS NULL FOR SHARE OF p,customer',[ctx.tenantId,ctx.entityId,mappings.map(m=>m.destinationId)]);
   const parents=new Map(visible.rows.map(r=>[String(r.id).toLowerCase(),String(r.customer_id).toLowerCase()]));
   if(parents.size!==mappings.length||mappings.some((m,i)=>parents.get(m.destinationId.toLowerCase())!==String(rows[i]!.record.customerId).toLowerCase()))throw new ApiError('FORBIDDEN',403,'Imported records are no longer accessible');
   return {kind:'properties',accepted:rows.length,replayed:true,mappings};
  }
  const existing=await c.query('SELECT 1 FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key LIKE $5 LIMIT 1',[ctx.tenantId,ctx.entityId,reservedSubject,receiptKind,fileSha256+':%']);
  if(existing.rowCount)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file was previously submitted in a different import mode');
  const mappings:Mapping[]=[];
  for(const row of rows){const record=await insertRecord(c,ctx,'properties',row.record);await appendAudit(c,ctx,{kind:'properties',record,action:'create',commandId:randomUUID(),beforeRevision:null});mappings.push({sourceId:row.sourceId,destinationId:record.id});}
  await c.query('INSERT INTO roof_ops.command_receipt(tenant_id,entity_id,subject,kind,key,request_hash,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...identity,hash,JSON.stringify({accepted:rows.length,mappings})]);
  return {kind:'properties',accepted:rows.length,replayed:false,mappings};
 });}catch(error){const code=(error as {code?:string}).code;if(attempt<2&&(code==='40001'||code==='40P01'))continue;throw safeDatabaseError(error);}
}

/** One complete reviewed job file per transaction; no partial batches. */
export async function bulkImportReviewedJobs(pool:Pool,ctx:RequestContext,input:unknown){
 assertContext(ctx);for(const grant of ['customers:read','properties:read','jobs:read','jobs:create'])requireGrant(ctx,grant);
 if(!uuidPattern.test(ctx.subject))throw new ApiError('FORBIDDEN',403,'Current membership required');
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='fileSha256,rows')return invalid();
 const p=input as Record<string,unknown>;
 if(typeof p.fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(p.fileSha256)||!Array.isArray(p.rows)||p.rows.length<1||p.rows.length>100)return invalid();
 const seen=new Set<string>();
 const rows=p.rows.map(value=>{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='record,sourceId')return invalid();
  const row=value as Record<string,unknown>,id=row.sourceId;
  if(typeof id!=='string'||!id.trim()||id.length>512||!(id as string&{isWellFormed():boolean}).isWellFormed()||id.includes('\0')||seen.has(id))return invalid();
  seen.add(id);const record=Object.fromEntries(Object.entries(validateCreate('jobs',row.record)).sort(([a],[b])=>a.localeCompare(b)));
  if(record.state!=='draft')throw new ApiError('INVALID_REQUEST',400,'Imported jobs must start in draft');
  return {sourceId:id,record};
 });
 const fileSha256=p.fileSha256,hash=createHash('sha256').update(JSON.stringify({mode:'reviewed-jobs-v1',fileSha256,rows})).digest('hex');
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
  if(!member||!Array.isArray(member.grants)||!['customers:read','properties:read','jobs:read','jobs:create'].every(g=>member.grants.includes(g))||!Array.isArray(member.branch_ids))throw new ApiError('FORBIDDEN',403,'Current membership required');
  const assigned=new Set((member.branch_ids as string[]).map(id=>id.toLowerCase()));
  const active=[...new Set(ctx.branchIds.map(id=>id.toLowerCase()).filter(id=>assigned.has(id)))].sort();
  if(!active.length)throw new ApiError('FORBIDDEN',403,'Current branch access required');
  for(const branch of active)if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branch])).rowCount)throw new ApiError('FORBIDDEN',403,'Active branch access required');
  for(const branch of [...new Set(rows.map(row=>String(row.record.branchId).toLowerCase()))].sort()){
   requireGrant(ctx,'jobs:create',branch);if(!assigned.has(branch)||!active.includes(branch))throw new ApiError('FORBIDDEN',403,'Current branch access required');
  }
  const receiptKind='bulk-import-v1:jobs';
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),reservedSubject,receiptKind,fileSha256])]);
  if((await c.query('SELECT 1 FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5',[ctx.tenantId,ctx.entityId,reservedSubject,plannedJobKind,fileSha256])).rowCount)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file was previously submitted in a different import mode');
  const identity=[ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),reservedSubject,reviewedJobKind,fileSha256];
  const prior=(await c.query('SELECT request_hash,response FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5',identity)).rows[0];
  if(prior){
   if(prior.request_hash!==hash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file was previously submitted with different values');
   const mappings=prior.response?.mappings as Mapping[];
   if(prior.response?.accepted!==rows.length||!Array.isArray(mappings)||mappings.length!==rows.length||mappings.some((m,i)=>!m||m.sourceId!==rows[i]!.sourceId||typeof m.destinationId!=='string'||!uuidPattern.test(m.destinationId))||new Set(mappings.map(m=>m.destinationId.toLowerCase())).size!==mappings.length)throw new ApiError('SERVICE_UNAVAILABLE',503,'Import receipt could not be verified');
   const visible=await c.query(`SELECT j.id,j.branch_id,j.customer_id,j.property_id FROM roof_ops.job j
    JOIN roof_ops.customer customer ON customer.tenant_id=j.tenant_id AND customer.entity_id=j.entity_id AND customer.id=j.customer_id
    JOIN roof_ops.property property ON property.tenant_id=j.tenant_id AND property.entity_id=j.entity_id AND property.id=j.property_id AND property.customer_id=j.customer_id
    WHERE j.tenant_id=$1 AND j.entity_id=$2 AND j.id=ANY($3::uuid[]) AND j.branch_id=ANY($4::uuid[]) AND j.state<>'archived' AND customer.disabled_at IS NULL
    FOR SHARE OF j,customer,property`,[ctx.tenantId,ctx.entityId,mappings.map(m=>m.destinationId),active]);
   const actual=new Map(visible.rows.map(r=>[String(r.id).toLowerCase(),r]));
   if(actual.size!==mappings.length||mappings.some((m,i)=>{const r=actual.get(m.destinationId.toLowerCase()),expected=rows[i]!.record;return !r||['branchId','customerId','propertyId'].some((key,j)=>String(r[['branch_id','customer_id','property_id'][j]!]).toLowerCase()!==String(expected[key]).toLowerCase());}))throw new ApiError('FORBIDDEN',403,'Imported records are no longer accessible');
   return {kind:'jobs',accepted:rows.length,replayed:true,mappings};
  }
  const existing=await c.query('SELECT 1 FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key LIKE $5 LIMIT 1',[ctx.tenantId,ctx.entityId,reservedSubject,receiptKind,fileSha256+':%']);
  if(existing.rowCount)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file was previously submitted in a different import mode');
  const mappings:Mapping[]=[];
  for(const row of rows){const record=await insertRecord(c,ctx,'jobs',row.record);await appendAudit(c,ctx,{kind:'jobs',record,action:'create',commandId:randomUUID(),beforeRevision:null});mappings.push({sourceId:row.sourceId,destinationId:record.id});}
  await c.query('INSERT INTO roof_ops.command_receipt(tenant_id,entity_id,subject,kind,key,request_hash,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...identity,hash,JSON.stringify({accepted:rows.length,mappings})]);
  return {kind:'jobs',accepted:rows.length,replayed:false,mappings};
 });}catch(error){const code=(error as {code?:string}).code;if(attempt<2&&(code==='40001'||code==='40P01'))continue;throw safeDatabaseError(error);}
}

/** Commit an ordered property chunk bound to one immutable whole-file manifest.
 * The server validates each committed chunk, but not unseen future chunks or
 * the original CSV bytes. Each chunk is independently atomic. */
export async function bulkImportPlannedProperties(pool:Pool,ctx:RequestContext,input:unknown){
 assertContext(ctx);for(const grant of ['customers:read','properties:read','properties:create'])requireGrant(ctx,grant);
 if(!uuidPattern.test(ctx.subject))throw new ApiError('FORBIDDEN',403,'Current membership required');
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='chunkIndex,fileSha256,manifest,rows')return invalid();
 const p=input as Record<string,unknown>;
 if(typeof p.fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(p.fileSha256)||!Array.isArray(p.manifest)||!p.manifest.length||p.manifest.length>256||!Number.isSafeInteger(p.chunkIndex)||Number(p.chunkIndex)<0||Number(p.chunkIndex)>=p.manifest.length||!Array.isArray(p.rows)||!p.rows.length||p.rows.length>100)return invalid();
 const fileSha256=p.fileSha256,index=Number(p.chunkIndex);let total=0;
 const manifest=p.manifest.map(value=>{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='count,digest')return invalid();
  const item=value as Record<string,unknown>;
  if(!Number.isSafeInteger(item.count)||Number(item.count)<1||Number(item.count)>100||typeof item.digest!=='string'||!/^[a-f0-9]{64}$/.test(item.digest))return invalid();
  total+=Number(item.count);if(total>10000)return invalid();return {count:Number(item.count),digest:item.digest};
 });
 if(manifest[index]!.count!==p.rows.length)return invalid();
 const seen=new Set<string>();
 const rows=p.rows.map(value=>{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='record,sourceId')return invalid();
  const row=value as Record<string,unknown>,id=row.sourceId;
  if(typeof id!=='string'||!id.trim()||id.length>512||!(id as string&{isWellFormed():boolean}).isWellFormed()||id.includes('\0')||seen.has(id))return invalid();
  seen.add(id);const record=Object.fromEntries(Object.entries(validateCreate('properties',row.record)).sort(([a],[b])=>a.localeCompare(b)));
  return {sourceId:id,record};
 });
 const sha=(value:unknown)=>createHash('sha256').update(JSON.stringify(value),'utf8').digest('hex');
 const chunkHash=sha(['roofus-property-chunk-v1',fileSha256,index,rows.map(row=>[row.sourceId,row.record.customerId,row.record.addressLine1,row.record.city,row.record.stateCode,row.record.postalCode])]);
 if(chunkHash!==manifest[index]!.digest)throw new ApiError('INVALID_REQUEST',400,'The submitted batch does not match its plan');
 const planHash=sha(['roofus-property-plan-v1',fileSha256,manifest.map(item=>[item.count,item.digest])]);
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
  if(!member||!Array.isArray(member.grants)||!['customers:read','properties:read','properties:create'].every(g=>member.grants.includes(g))||!Array.isArray(member.branch_ids))throw new ApiError('FORBIDDEN',403,'Current membership required');
  const assigned=new Set((member.branch_ids as string[]).map(id=>id.toLowerCase()));
  const active=[...new Set(ctx.branchIds.map(id=>id.toLowerCase()).filter(id=>assigned.has(id)))].sort();
  if(!active.length)throw new ApiError('FORBIDDEN',403,'Current branch access required');
  for(const branch of active)if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branch])).rowCount)throw new ApiError('FORBIDDEN',403,'Active branch access required');
  const receiptKind='bulk-import-v1:properties';
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),reservedSubject,receiptKind,fileSha256])]);
  const base=[ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),reservedSubject],identity=[...base,plannedPropertyKind,fileSha256];
  const marker=(await c.query('SELECT request_hash,response FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5',identity)).rows[0];
  if(marker){
   if(marker.request_hash!==planHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file already has a different import plan');
   if(marker.response?.chunkCount!==manifest.length||marker.response?.totalRows!==total)throw new ApiError('SERVICE_UNAVAILABLE',503,'The import plan could not be verified');
  }else{
   if(index!==0)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Start with the first batch');
   const existing=(await c.query('SELECT 1 FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND ((kind=$4 AND key LIKE $5) OR (kind=$6 AND key=$7)) LIMIT 1',[...base,receiptKind,fileSha256+':%',reviewedKind,fileSha256])).rowCount;
   if(existing)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file was previously submitted in a different import mode');
  }
  const chunkKey=fileSha256+':'+index,chunkIdentity=[...base,plannedPropertyChunkKind,chunkKey];
  const prior=(await c.query('SELECT request_hash,response FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5',chunkIdentity)).rows[0];
  if(prior){
   if(!marker||prior.request_hash!==chunkHash)throw new ApiError('SERVICE_UNAVAILABLE',503,'The import receipt could not be verified');
   const mappings=prior.response?.mappings as Mapping[];
   if(prior.response?.accepted!==rows.length||!Array.isArray(mappings)||mappings.length!==rows.length||mappings.some((m,i)=>!m||m.sourceId!==rows[i]!.sourceId||typeof m.destinationId!=='string'||!uuidPattern.test(m.destinationId))||new Set(mappings.map(m=>m.destinationId.toLowerCase())).size!==mappings.length)throw new ApiError('SERVICE_UNAVAILABLE',503,'The import receipt could not be verified');
   const visible=await c.query('SELECT p.id,p.customer_id FROM roof_ops.property p JOIN roof_ops.customer customer ON customer.tenant_id=p.tenant_id AND customer.entity_id=p.entity_id AND customer.id=p.customer_id WHERE p.tenant_id=$1 AND p.entity_id=$2 AND p.id=ANY($3::uuid[]) AND customer.disabled_at IS NULL FOR SHARE OF p,customer',[ctx.tenantId,ctx.entityId,mappings.map(m=>m.destinationId)]);
   const parents=new Map(visible.rows.map(r=>[String(r.id).toLowerCase(),String(r.customer_id).toLowerCase()]));
   if(parents.size!==mappings.length||mappings.some((m,i)=>parents.get(m.destinationId.toLowerCase())!==String(rows[i]!.record.customerId).toLowerCase()))throw new ApiError('FORBIDDEN',403,'Imported records are no longer accessible');
   return {kind:'properties',chunkIndex:index,accepted:rows.length,replayed:true,mappings};
  }
  if(marker&&index===0)throw new ApiError('SERVICE_UNAVAILABLE',503,'The first import receipt is unavailable');
  const committed=(await c.query('SELECT key,response FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key LIKE $5',[...base,plannedPropertyChunkKind,fileSha256+':%'])).rows;
  const expectedKeys=new Set(Array.from({length:index},(_,i)=>fileSha256+':'+i)),priorIds=new Set<string>();
  if(committed.length!==index||committed.some(r=>!expectedKeys.has(r.key)))throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Complete earlier batches first');
  for(const receipt of committed){if(!Array.isArray(receipt.response?.mappings))throw new ApiError('SERVICE_UNAVAILABLE',503,'The import receipt could not be verified');for(const item of receipt.response.mappings){if(!item||typeof item.sourceId!=='string'||priorIds.has(item.sourceId))throw new ApiError('SERVICE_UNAVAILABLE',503,'The import receipt could not be verified');priorIds.add(item.sourceId);}}
  if(rows.some(row=>priorIds.has(row.sourceId)))throw new ApiError('IDEMPOTENCY_CONFLICT',409,'A source ID was already used in an earlier batch');
  if(!marker)await c.query('INSERT INTO roof_ops.command_receipt(tenant_id,entity_id,subject,kind,key,request_hash,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...identity,planHash,JSON.stringify({chunkCount:manifest.length,totalRows:total})]);
  const mappings:Mapping[]=[];for(const row of rows){const record=await insertRecord(c,ctx,'properties',row.record);await appendAudit(c,ctx,{kind:'properties',record,action:'create',commandId:randomUUID(),beforeRevision:null});mappings.push({sourceId:row.sourceId,destinationId:record.id});}
  await c.query('INSERT INTO roof_ops.command_receipt(tenant_id,entity_id,subject,kind,key,request_hash,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...chunkIdentity,chunkHash,JSON.stringify({accepted:rows.length,mappings})]);
  return {kind:'properties',chunkIndex:index,accepted:rows.length,replayed:false,mappings};
 });}catch(error){const code=(error as {code?:string}).code;if(attempt<2&&(code==='40001'||code==='40P01'))continue;throw safeDatabaseError(error);}
}

/** Commit an ordered job chunk bound to one immutable whole-file manifest.
 * The server validates each committed chunk, but not unseen future chunks or
 * the original CSV bytes. Each chunk is independently atomic. */
export async function bulkImportPlannedJobs(pool:Pool,ctx:RequestContext,input:unknown){
 assertContext(ctx);for(const grant of ['customers:read','properties:read','jobs:read','jobs:create'])requireGrant(ctx,grant);
 if(!uuidPattern.test(ctx.subject))throw new ApiError('FORBIDDEN',403,'Current membership required');
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='chunkIndex,fileSha256,manifest,rows')return invalid();
 const p=input as Record<string,unknown>;
 if(typeof p.fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(p.fileSha256)||!Array.isArray(p.manifest)||!p.manifest.length||p.manifest.length>256||!Number.isSafeInteger(p.chunkIndex)||Number(p.chunkIndex)<0||Number(p.chunkIndex)>=p.manifest.length||!Array.isArray(p.rows)||!p.rows.length||p.rows.length>100)return invalid();
 const fileSha256=p.fileSha256,index=Number(p.chunkIndex);let total=0;
 const manifest=p.manifest.map(value=>{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='count,digest')return invalid();
  const item=value as Record<string,unknown>;
  if(!Number.isSafeInteger(item.count)||Number(item.count)<1||Number(item.count)>100||typeof item.digest!=='string'||!/^[a-f0-9]{64}$/.test(item.digest))return invalid();
  total+=Number(item.count);if(total>10000)return invalid();return {count:Number(item.count),digest:item.digest};
 });
 if(manifest[index]!.count!==p.rows.length)return invalid();
 const seen=new Set<string>();
 const rows=p.rows.map(value=>{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='record,sourceId')return invalid();
  const row=value as Record<string,unknown>,id=row.sourceId;
  if(typeof id!=='string'||!id.trim()||id.length>512||!(id as string&{isWellFormed():boolean}).isWellFormed()||id.includes('\0')||seen.has(id))return invalid();
  seen.add(id);const record=Object.fromEntries(Object.entries(validateCreate('jobs',row.record)).sort(([a],[b])=>a.localeCompare(b)));
  if(record.state!=='draft')throw new ApiError('INVALID_REQUEST',400,'Imported jobs must start in draft');
  return {sourceId:id,record};
 });
 const sha=(value:unknown)=>createHash('sha256').update(JSON.stringify(value),'utf8').digest('hex');
 const chunkHash=sha(['roofus-job-chunk-v1',fileSha256,index,rows.map(row=>[row.sourceId,row.record.branchId,row.record.customerId,row.record.propertyId,row.record.number,row.record.name,row.record.state])]);
 if(chunkHash!==manifest[index]!.digest)throw new ApiError('INVALID_REQUEST',400,'The submitted batch does not match its plan');
 const planHash=sha(['roofus-job-plan-v1',fileSha256,manifest.map(item=>[item.count,item.digest])]);
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
  if(!member||!Array.isArray(member.grants)||!['customers:read','properties:read','jobs:read','jobs:create'].every(g=>member.grants.includes(g))||!Array.isArray(member.branch_ids))throw new ApiError('FORBIDDEN',403,'Current membership required');
  const assigned=new Set((member.branch_ids as string[]).map(id=>id.toLowerCase()));
  const active=[...new Set(ctx.branchIds.map(id=>id.toLowerCase()).filter(id=>assigned.has(id)))].sort();
  if(!active.length)throw new ApiError('FORBIDDEN',403,'Current branch access required');
  for(const branch of active)if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branch])).rowCount)throw new ApiError('FORBIDDEN',403,'Active branch access required');
  for(const branch of [...new Set(rows.map(row=>String(row.record.branchId).toLowerCase()))].sort()){
   requireGrant(ctx,'jobs:create',branch);if(!assigned.has(branch)||!active.includes(branch))throw new ApiError('FORBIDDEN',403,'Current branch access required');
  }
  const receiptKind='bulk-import-v1:jobs';
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),reservedSubject,receiptKind,fileSha256])]);
  const base=[ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),reservedSubject],identity=[...base,plannedJobKind,fileSha256];
  const marker=(await c.query('SELECT request_hash,response FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5',identity)).rows[0];
  if(marker){
   if(marker.request_hash!==planHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file already has a different import plan');
   if(marker.response?.chunkCount!==manifest.length||marker.response?.totalRows!==total)throw new ApiError('SERVICE_UNAVAILABLE',503,'The import plan could not be verified');
  }else{
   if(index!==0)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Start with the first batch');
   const existing=(await c.query('SELECT 1 FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND ((kind=$4 AND key LIKE $5) OR (kind=$6 AND key=$7)) LIMIT 1',[...base,receiptKind,fileSha256+':%',reviewedJobKind,fileSha256])).rowCount;
   if(existing)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This file was previously submitted in a different import mode');
  }
  const chunkKey=fileSha256+':'+index,chunkIdentity=[...base,plannedJobChunkKind,chunkKey];
  const prior=(await c.query('SELECT request_hash,response FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5',chunkIdentity)).rows[0];
  if(prior){
   if(!marker||prior.request_hash!==chunkHash)throw new ApiError('SERVICE_UNAVAILABLE',503,'The import receipt could not be verified');
   const mappings=prior.response?.mappings as Mapping[];
   if(prior.response?.accepted!==rows.length||!Array.isArray(mappings)||mappings.length!==rows.length||mappings.some((m,i)=>!m||m.sourceId!==rows[i]!.sourceId||typeof m.destinationId!=='string'||!uuidPattern.test(m.destinationId))||new Set(mappings.map(m=>m.destinationId.toLowerCase())).size!==mappings.length)throw new ApiError('SERVICE_UNAVAILABLE',503,'The import receipt could not be verified');
   const visible=await c.query(`SELECT j.id,j.branch_id,j.customer_id,j.property_id FROM roof_ops.job j
    JOIN roof_ops.customer customer ON customer.tenant_id=j.tenant_id AND customer.entity_id=j.entity_id AND customer.id=j.customer_id
    JOIN roof_ops.property property ON property.tenant_id=j.tenant_id AND property.entity_id=j.entity_id AND property.id=j.property_id AND property.customer_id=j.customer_id
    WHERE j.tenant_id=$1 AND j.entity_id=$2 AND j.id=ANY($3::uuid[]) AND j.branch_id=ANY($4::uuid[]) AND j.state<>'archived' AND customer.disabled_at IS NULL
    FOR SHARE OF j,customer,property`,[ctx.tenantId,ctx.entityId,mappings.map(m=>m.destinationId),active]);
   const actual=new Map(visible.rows.map(r=>[String(r.id).toLowerCase(),r]));
   if(actual.size!==mappings.length||mappings.some((m,i)=>{const r=actual.get(m.destinationId.toLowerCase()),expected=rows[i]!.record;return !r||['branchId','customerId','propertyId'].some((key,j)=>String(r[['branch_id','customer_id','property_id'][j]!]).toLowerCase()!==String(expected[key]).toLowerCase());}))throw new ApiError('FORBIDDEN',403,'Imported records are no longer accessible');
   return {kind:'jobs',chunkIndex:index,accepted:rows.length,replayed:true,mappings};
  }
  if(marker&&index===0)throw new ApiError('SERVICE_UNAVAILABLE',503,'The first import receipt is unavailable');
  const committed=(await c.query('SELECT key,response FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key LIKE $5',[...base,plannedJobChunkKind,fileSha256+':%'])).rows;
  const expectedKeys=new Set(Array.from({length:index},(_,i)=>fileSha256+':'+i)),priorIds=new Set<string>();
  if(committed.length!==index||committed.some(r=>!expectedKeys.has(r.key)))throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Complete earlier batches first');
  for(const receipt of committed){if(!Array.isArray(receipt.response?.mappings))throw new ApiError('SERVICE_UNAVAILABLE',503,'The import receipt could not be verified');for(const item of receipt.response.mappings){if(!item||typeof item.sourceId!=='string'||priorIds.has(item.sourceId))throw new ApiError('SERVICE_UNAVAILABLE',503,'The import receipt could not be verified');priorIds.add(item.sourceId);}}
  if(rows.some(row=>priorIds.has(row.sourceId)))throw new ApiError('IDEMPOTENCY_CONFLICT',409,'A source ID was already used in an earlier batch');
  if(!marker)await c.query('INSERT INTO roof_ops.command_receipt(tenant_id,entity_id,subject,kind,key,request_hash,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...identity,planHash,JSON.stringify({chunkCount:manifest.length,totalRows:total})]);
  const mappings:Mapping[]=[];for(const row of rows){const record=await insertRecord(c,ctx,'jobs',row.record);await appendAudit(c,ctx,{kind:'jobs',record,action:'create',commandId:randomUUID(),beforeRevision:null});mappings.push({sourceId:row.sourceId,destinationId:record.id});}
  await c.query('INSERT INTO roof_ops.command_receipt(tenant_id,entity_id,subject,kind,key,request_hash,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...chunkIdentity,chunkHash,JSON.stringify({accepted:rows.length,mappings})]);
  return {kind:'jobs',chunkIndex:index,accepted:rows.length,replayed:false,mappings};
 });}catch(error){const code=(error as {code?:string}).code;if(attempt<2&&(code==='40001'||code==='40P01'))continue;throw safeDatabaseError(error);}
}
