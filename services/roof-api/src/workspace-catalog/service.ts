import type {Pool,PoolClient} from 'pg';
import {createHash,randomUUID} from 'node:crypto';
import {assertContext,requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';

const fail=(code:string,status:number,message:string):never=>{throw new ApiError(code,status,message);};
const tables={customers:'customer',properties:'property',jobs:'job'} as const;
type CatalogKind=keyof typeof tables;
const uniqueSorted=(values:string[])=>[...new Set(values)].sort();

// Read and lock under one writable repeatable-read snapshot. This module also
// records bounded export-page evidence in the same transaction.
async function withCatalogSnapshot<T>(pool:Pool,ctx:RequestContext,fn:(c:PoolClient)=>Promise<T>):Promise<T>{
 assertContext(ctx);const c=await pool.connect();let broken:Error|undefined;
 try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await c.query("SET LOCAL TIME ZONE 'UTC'");
  await c.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[ctx.tenantId,ctx.entityId]);
  const result=await fn(c);await c.query('COMMIT');return result;
 }catch(e){try{await c.query('ROLLBACK');}catch(x){broken=x instanceof Error?x:new Error('Rollback failed');}throw e;}
 finally{c.release(broken);}
}

async function currentAuthority(c:PoolClient,ctx:RequestContext,kinds:CatalogKind[]){
 for(const kind of kinds)requireGrant(ctx,kind+':read');
 if(!uuidPattern.test(ctx.subject))return fail('FORBIDDEN',403,'Current membership required');
 const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
 if(!member||!Array.isArray(member.grants)||!Array.isArray(member.branch_ids)||kinds.some(k=>!member.grants.includes(k+':read')))return fail('FORBIDDEN',403,'Current membership required');
 const allowedGrants=new Set(member.grants as string[]),assigned=new Set((member.branch_ids as string[]).map(x=>x.toLowerCase()));
 const grants=uniqueSorted(ctx.grants.filter(x=>allowedGrants.has(x)));
 const branchIds=uniqueSorted(ctx.branchIds.map(x=>x.toLowerCase()).filter(x=>assigned.has(x)));
 if(!branchIds.length)return fail('FORBIDDEN',403,'Current branch access required');
 // Fence deactivation through the same share-lock helper as search.
 for(const branchId of branchIds){if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branchId])).rowCount)return fail('CATALOG_CHANGED',409,'Branch access changed. Refresh the workspace.');}
 return {subject:ctx.subject.toLowerCase(),tenantId:ctx.tenantId.toLowerCase(),entityId:ctx.entityId.toLowerCase(),branchIds,grants};
}

async function fingerprint(c:PoolClient,ctx:RequestContext,kind:CatalogKind,branchIds:string[]){
 // Full canonical JSONB rows cover inserts, deletes, direct updates that do not
 // increment revision, and job branch transfers. Only a digest is returned.
 const args:unknown[]=[ctx.tenantId,ctx.entityId];
 let branch='';if(kind==='jobs'){args.push(branchIds);branch=' AND t.branch_id=ANY($3::uuid[])';}
 const digest=(await c.query(`SELECT encode(sha256(convert_to(coalesce(string_agg(encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex'),'' ORDER BY t.id),''),'UTF8')),'hex') AS fingerprint FROM roof_ops.${tables[kind]} t WHERE t.tenant_id=$1 AND t.entity_id=$2${branch}`,args)).rows[0]?.fingerprint;
 if(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))return fail('CATALOG_INVALID',503,'Catalog could not be verified.');
 return digest as string;
}

/** Read a bounded page and an independent digest from the same scoped snapshot. */
export async function workspaceCatalog(pool:Pool,ctx:RequestContext,kind:unknown,input:{limit?:unknown;cursor?:unknown}={}){
 if(typeof kind!=='string'||!Object.hasOwn(tables,kind))return fail('INVALID_REQUEST',400,'Unknown catalog kind');
 const catalogKind=kind as CatalogKind,table=tables[catalogKind];
 if(input.cursor!==undefined&&(typeof input.cursor!=='string'||!uuidPattern.test(input.cursor)))return fail('INVALID_REQUEST',400,'Invalid catalog cursor');
 if(input.limit!==undefined&&(typeof input.limit!=='string'||!/^[1-9]\d{0,2}$/.test(input.limit)||Number(input.limit)>500))return fail('INVALID_REQUEST',400,'Catalog limit must be 1 to 500');
 const limit=input.limit===undefined?500:Number(input.limit),cursor=typeof input.cursor==='string'?input.cursor.toLowerCase():null;
 return withCatalogSnapshot(pool,ctx,async c=>{
  const scope=await currentAuthority(c,ctx,[catalogKind]),branchIds=scope.branchIds;
  const digest=await fingerprint(c,ctx,catalogKind,branchIds);
  const args:unknown[]=[ctx.tenantId,ctx.entityId,cursor,limit+1];
  let branch='';if(kind==='jobs'){args.push(branchIds);branch=' AND branch_id=ANY($5::uuid[])';}
  const rows=(await c.query(`SELECT * FROM roof_ops.${table} WHERE tenant_id=$1 AND entity_id=$2 AND ($3::uuid IS NULL OR id>$3)${branch} ORDER BY id LIMIT $4`,args)).rows;
  const records=rows.slice(0,limit).map(mapRow);
  return {records,nextCursor:rows.length>limit?records.at(-1)!.id:null,catalogFingerprint:digest,scope};
 });
}

/** Tenant-export pages use the same current membership, branch scope and full
 * catalog digest as the workspace catalog. Each returned page is auditable;
 * no export contents are retained in the audit table. */
export async function tenantDataExport(pool:Pool,ctx:RequestContext,kind:unknown,input:{limit?:unknown;afterId?:unknown}={}){
 if(typeof kind!=='string'||!Object.hasOwn(tables,kind))return fail('INVALID_REQUEST',400,'Unknown export record kind');
 const exportKind=kind as CatalogKind,table=tables[exportKind];
 if(input.afterId!==undefined&&(typeof input.afterId!=='string'||!uuidPattern.test(input.afterId)))return fail('INVALID_REQUEST',400,'Invalid export cursor');
 if(input.limit!==undefined&&(typeof input.limit!=='string'||!/^[1-9]\d{0,2}$/.test(input.limit)||Number(input.limit)>500))return fail('INVALID_REQUEST',400,'Export page limit must be 1 to 500');
 const limit=input.limit===undefined?500:Number(input.limit),afterId=typeof input.afterId==='string'?input.afterId.toLowerCase():null;
 return withCatalogSnapshot(pool,ctx,async c=>{
  const scope=await currentAuthority(c,ctx,[exportKind]),branchIds=scope.branchIds;
  const catalogSha256=await fingerprint(c,ctx,exportKind,branchIds);
  const args:unknown[]=[ctx.tenantId,ctx.entityId,afterId,limit+1];
  let branch='';if(exportKind==='jobs'){args.push(branchIds);branch=' AND branch_id=ANY($5::uuid[])';}
  const rows=(await c.query(`SELECT * FROM roof_ops.${table} WHERE tenant_id=$1 AND entity_id=$2 AND ($3::uuid IS NULL OR id>$3)${branch} ORDER BY id LIMIT $4`,args)).rows;
  const records=rows.slice(0,limit).map(mapRow),nextCursor=rows.length>limit?records.at(-1)!.id:null;
  const contentSha256=createHash('sha256').update(JSON.stringify(records),'utf8').digest('hex'),exportId=randomUUID();
  const capturedAt=(await c.query('SELECT clock_timestamp() AS captured_at')).rows[0].captured_at;
  await c.query(`INSERT INTO roof_ops.tenant_data_export_audit
    (tenant_id,entity_id,id,member_id,request_id,record_kind,after_id,next_cursor,page_limit,record_count,
     content_sha256,catalog_sha256,branch_ids,captured_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [ctx.tenantId,ctx.entityId,exportId,ctx.subject,ctx.requestId,exportKind,afterId,nextCursor,limit,records.length,
     contentSha256,catalogSha256,branchIds,capturedAt]);
  return {format:'roofus-record-export-page-v1',kind:exportKind,exportId,records,nextCursor,
    catalogFingerprint:catalogSha256,pageSha256:contentSha256,capturedAt,scope};
 });
}

async function currentAuditBranches(c:PoolClient,ctx:RequestContext){
 requireGrant(ctx,'scope:read');
 if(!uuidPattern.test(ctx.subject))return fail('FORBIDDEN',403,'Current membership required');
 const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',
  [ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
 if(!member||!Array.isArray(member.grants)||!member.grants.includes('scope:read')||
  !Array.isArray(member.branch_ids))return fail('FORBIDDEN',403,'Current membership required');
 const assigned=new Set((member.branch_ids as string[]).map(x=>x.toLowerCase()));
 const branchIds=uniqueSorted(ctx.branchIds.map(x=>x.toLowerCase()).filter(x=>assigned.has(x)));
 if(!branchIds.length)return fail('FORBIDDEN',403,'Current branch access required');
 for(const branchId of branchIds){
  if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branchId])).rowCount)
   return fail('AUDIT_SCOPE_CHANGED',409,'Branch access changed. Refresh the workspace.');
 }
 return branchIds;
}

/** Returns metadata only. Exported records and file contents are never exposed here. */
export async function tenantExportAuditHistory(pool:Pool,ctx:RequestContext,input:{limit?:unknown;cursor?:unknown}={}){
 if(input.limit!==undefined&&(typeof input.limit!=='string'||!/^[1-9]\d{0,2}$/.test(input.limit)||Number(input.limit)>500))
  return fail('INVALID_REQUEST',400,'Audit history limit must be 1 to 500');
 const limit=input.limit===undefined?100:Number(input.limit);
 let before:{capturedAt:string;id:string}|null=null;
 if(input.cursor!==undefined){
  if(typeof input.cursor!=='string'||!/^[A-Za-z0-9_-]{24,160}$/.test(input.cursor))
   return fail('INVALID_REQUEST',400,'Invalid audit history cursor');
  const decoded=Buffer.from(input.cursor,'base64url').toString('utf8');
  const match=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)\|([a-f0-9-]{36})$/i.exec(decoded);
  const capturedAt=match?.[1],exportId=match?.[2];
  if(!capturedAt||!exportId||!uuidPattern.test(exportId)||!Number.isFinite(Date.parse(capturedAt))||
   new Date(capturedAt).toISOString()!==capturedAt)return fail('INVALID_REQUEST',400,'Invalid audit history cursor');
  before={capturedAt,id:exportId.toLowerCase()};
 }
 return withCatalogSnapshot(pool,ctx,async c=>{
  const branchIds=await currentAuditBranches(c,ctx);
  const rows=(await c.query('SELECT id,member_id,request_id,record_kind,after_id,next_cursor,page_limit,record_count,'+
   'content_sha256,catalog_sha256,branch_ids,captured_at FROM roof_ops.tenant_data_export_audit '+
   'WHERE tenant_id=$1 AND entity_id=$2 AND branch_ids <@ $3::uuid[] AND '+
   '($4::timestamptz IS NULL OR captured_at<$4::timestamptz OR (captured_at=$4::timestamptz AND id<$5::uuid)) '+
   'ORDER BY captured_at DESC,id DESC LIMIT $6',
   [ctx.tenantId,ctx.entityId,branchIds,before?.capturedAt??null,before?.id??null,limit+1])).rows;
  const events=rows.slice(0,limit).map(row=>({
   exportId:row.id,actorId:row.member_id,requestId:row.request_id,kind:row.record_kind,
   afterId:row.after_id,nextRecordId:row.next_cursor,pageLimit:row.page_limit,recordCount:row.record_count,
   contentSha256:row.content_sha256,catalogFingerprint:row.catalog_sha256,
   branchIds:(row.branch_ids as string[]).map(id=>id.toLowerCase()),
   capturedAt:(row.captured_at instanceof Date?row.captured_at:new Date(row.captured_at)).toISOString()
  }));
  const last=events.at(-1);
  const nextCursor=rows.length>limit&&last?
   Buffer.from(last.capturedAt+'|'+last.exportId,'utf8').toString('base64url'):null;
  return {format:'roofus-tenant-export-audit-v1',events,nextCursor,
   scope:{tenantId:ctx.tenantId.toLowerCase(),entityId:ctx.entityId.toLowerCase(),branchIds}};
 });
}

type AuditHoldAction='hold_requested'|'hold_approved'|'hold_rejected'|'release_requested'|'hold_released';
type AuditHoldEvent={eventId:string;holdId:string;exportId:string;revision:number;action:AuditHoldAction;actorId:string;
 reason:string;requestId:string;recordKind:CatalogKind;exportCapturedAt:string;branchIds:string[];occurredAt:string;eventSha256:string};
const holdEventDigest=(event:Omit<AuditHoldEvent,'eventSha256'>)=>
 createHash('sha256').update(JSON.stringify(event),'utf8').digest('hex');

function publicAuditHoldEvent(row:any):AuditHoldEvent{
 const event:Omit<AuditHoldEvent,'eventSha256'>={
  eventId:String(row.id).toLowerCase(),holdId:String(row.hold_id).toLowerCase(),exportId:String(row.export_id).toLowerCase(),
  revision:Number(row.revision),action:row.action as AuditHoldAction,actorId:String(row.actor_id),reason:String(row.reason),
  requestId:String(row.request_id).toLowerCase(),recordKind:row.record_kind as CatalogKind,
  exportCapturedAt:(row.export_captured_at instanceof Date?row.export_captured_at:new Date(row.export_captured_at)).toISOString(),
  branchIds:(row.branch_ids as string[]).map(id=>id.toLowerCase()),
  occurredAt:(row.occurred_at instanceof Date?row.occurred_at:new Date(row.occurred_at)).toISOString()
 };
 const eventSha256=String(row.event_sha256);
 if(!uuidPattern.test(event.eventId)||!uuidPattern.test(event.holdId)||!uuidPattern.test(event.exportId)||
  !Number.isSafeInteger(event.revision)||event.revision<1||!['hold_requested','hold_approved','hold_rejected','release_requested','hold_released'].includes(event.action)||
  !['customers','properties','jobs'].includes(event.recordKind)||!uuidPattern.test(event.requestId)||!event.branchIds.length||
  event.branchIds.some(id=>!uuidPattern.test(id))||!Number.isFinite(Date.parse(event.exportCapturedAt))||
  !Number.isFinite(Date.parse(event.occurredAt))||!/^[a-f0-9]{64}$/.test(eventSha256)||holdEventDigest(event)!==eventSha256)
  return fail('AUDIT_HOLD_INTEGRITY',503,'Legal-hold event integrity check failed');
 return {...event,eventSha256};
}

async function withAuditCommand<T>(pool:Pool,ctx:RequestContext,fn:(c:PoolClient)=>Promise<T>):Promise<T>{
 assertContext(ctx);const c=await pool.connect();let broken:Error|undefined;
 try{await c.query('BEGIN ISOLATION LEVEL READ COMMITTED');await c.query("SET LOCAL TIME ZONE 'UTC'");
  await c.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[ctx.tenantId,ctx.entityId]);
  const result=await fn(c);await c.query('COMMIT');return result;
 }catch(e){try{await c.query('ROLLBACK');}catch(x){broken=x instanceof Error?x:new Error('Rollback failed');}throw e;}
 finally{c.release(broken);}
}

async function currentAuditHoldActor(c:PoolClient,ctx:RequestContext,needed:string|string[]){
 if(!uuidPattern.test(ctx.subject))return fail('FORBIDDEN',403,'Current membership required');
 const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',
  [ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
 if(!member||!Array.isArray(member.grants)||!Array.isArray(member.branch_ids))return fail('FORBIDDEN',403,'Current membership required');
 const memberGrants=new Set(member.grants as string[]),grants=uniqueSorted(ctx.grants.filter(g=>memberGrants.has(g)));
 const assigned=new Set((member.branch_ids as string[]).map((id:string)=>id.toLowerCase()));
 const branchIds=uniqueSorted(ctx.branchIds.map(id=>id.toLowerCase()).filter(id=>assigned.has(id)));
 if(!branchIds.length)return fail('FORBIDDEN',403,'Current branch access required');
 const actor={...ctx,branchIds,grants};requireGrant(actor,'scope:read');
 for(const branchId of branchIds){
  if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branchId])).rowCount)
   return fail('AUDIT_SCOPE_CHANGED',409,'Branch access changed. Refresh the workspace.');
 }
 const alternatives=Array.isArray(needed)?needed:[needed];
 if(alternatives.length&&!alternatives.some(grant=>grants.includes(grant)))return fail('FORBIDDEN',403,'Legal-hold permission required');
 return {actor,branchIds};
}

/** Returns append-only legal-hold decisions, not exported business data. */
export async function tenantExportAuditHoldHistory(pool:Pool,ctx:RequestContext,input:{limit?:unknown;cursor?:unknown}={}){
 if(input.limit!==undefined&&(typeof input.limit!=='string'||!/^[1-9]\d{0,2}$/.test(input.limit)||Number(input.limit)>500))
  return fail('INVALID_REQUEST',400,'Legal-hold history limit must be 1 to 500');
 const limit=input.limit===undefined?100:Number(input.limit);
 let before:{occurredAt:string;id:string}|null=null;
 if(input.cursor!==undefined){
  if(typeof input.cursor!=='string'||!/^[A-Za-z0-9_-]{24,160}$/.test(input.cursor))return fail('INVALID_REQUEST',400,'Invalid legal-hold history cursor');
  const match=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)\|([a-f0-9-]{36})$/i.exec(Buffer.from(input.cursor,'base64url').toString('utf8'));
  const occurredAt=match?.[1],eventId=match?.[2];
  if(!occurredAt||!eventId||!uuidPattern.test(eventId)||!Number.isFinite(Date.parse(occurredAt))||new Date(occurredAt).toISOString()!==occurredAt)
   return fail('INVALID_REQUEST',400,'Invalid legal-hold history cursor');
  before={occurredAt,id:eventId.toLowerCase()};
 }
 return withCatalogSnapshot(pool,ctx,async c=>{
  const {branchIds}=await currentAuditHoldActor(c,ctx,['tenant.audit:hold','tenant.audit:review']);
  const rows=(await c.query('SELECT id,hold_id,export_id,revision,action,actor_id,reason,request_id,record_kind,'+
   'export_captured_at,branch_ids,occurred_at,event_sha256 FROM roof_ops.tenant_data_export_audit_hold_event '+
   'WHERE tenant_id=$1 AND entity_id=$2 AND branch_ids <@ $3::uuid[] AND '+
   '($4::timestamptz IS NULL OR occurred_at<$4::timestamptz OR (occurred_at=$4::timestamptz AND id<$5::uuid)) '+
   'ORDER BY occurred_at DESC,id DESC LIMIT $6',
   [ctx.tenantId,ctx.entityId,branchIds,before?.occurredAt??null,before?.id??null,limit+1])).rows;
  const events=rows.slice(0,limit).map(publicAuditHoldEvent),last=events.at(-1);
  const nextCursor=rows.length>limit&&last?Buffer.from(last.occurredAt+'|'+last.eventId,'utf8').toString('base64url'):null;
  return {format:'roofus-tenant-export-audit-holds-v1',events,nextCursor,
   scope:{tenantId:ctx.tenantId.toLowerCase(),entityId:ctx.entityId.toLowerCase(),branchIds}};
 });
}

/** Hold commands use two distinct current members for request/review and release/review. */
export async function tenantExportAuditHoldCommand(pool:Pool,ctx:RequestContext,raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('INVALID_REQUEST',400,'Legal-hold action required');
 const input=raw as Record<string,unknown>,action=input.action;
 if(!['request','approve','reject','request_release','release'].includes(String(action)))return fail('INVALID_REQUEST',400,'Unsupported legal-hold action');
 const requesting=action==='request',allowed=requesting?['action','exportId','reason']:['action','holdId','expectedRevision','reason'];
 if(Object.keys(input).some(key=>!allowed.includes(key))||allowed.some(key=>!(key in input)))
  return fail('INVALID_REQUEST',400,'Unexpected or missing legal-hold fields');
 if(typeof input.reason!=='string'||input.reason.trim().length<10||input.reason.trim().length>1000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(input.reason))
  return fail('INVALID_REQUEST',400,'A plain-language reason between 10 and 1000 characters is required');
 const reason=input.reason.trim();
 if(!uuidPattern.test(ctx.requestId))return fail('INVALID_REQUEST',400,'A valid request identifier is required');
 if(requesting){if(typeof input.exportId!=='string'||!uuidPattern.test(input.exportId))return fail('INVALID_REQUEST',400,'An export history identifier is required');}
 else if(typeof input.holdId!=='string'||!uuidPattern.test(input.holdId)||!Number.isSafeInteger(input.expectedRevision)||Number(input.expectedRevision)<1)
  return fail('INVALID_REQUEST',400,'A hold identifier and current revision are required');
 const actionGrant=(action==='request'||action==='request_release')?'tenant.audit:hold':'tenant.audit:review';
 return withAuditCommand(pool,ctx,async c=>{
  const lockId=requesting?String(input.exportId).toLowerCase():String(input.holdId).toLowerCase();
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[
   JSON.stringify(['tenant-export-audit-hold',ctx.tenantId,ctx.entityId,lockId])]);
  const {actor,branchIds}=await currentAuditHoldActor(c,ctx,actionGrant);
  let holdId:string,exportId:string,recordKind:CatalogKind,exportCapturedAt:string,sourceBranches:string[],revision:number;
  if(requesting){
   exportId=String(input.exportId).toLowerCase();
   const source=(await c.query('SELECT id,record_kind,captured_at,branch_ids FROM roof_ops.tenant_data_export_audit '+
    'WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND branch_ids <@ $4::uuid[]',
    [ctx.tenantId,ctx.entityId,exportId,branchIds])).rows[0];
   if(!source)return fail('NOT_FOUND',404,'Export audit entry is unavailable in the current branch scope');
   const latest=(await c.query('SELECT DISTINCT ON (hold_id) hold_id,action FROM roof_ops.tenant_data_export_audit_hold_event '+
    'WHERE tenant_id=$1 AND entity_id=$2 AND export_id=$3 ORDER BY hold_id,revision DESC',
    [ctx.tenantId,ctx.entityId,exportId])).rows;
   if(latest.some(row=>['hold_requested','hold_approved','release_requested'].includes(row.action)))
    return fail('LEGAL_HOLD_ALREADY_OPEN',409,'This export history entry already has a pending or active legal hold');
   holdId=randomUUID();revision=1;recordKind=source.record_kind;
   exportCapturedAt=(source.captured_at instanceof Date?source.captured_at:new Date(source.captured_at)).toISOString();
   sourceBranches=(source.branch_ids as string[]).map((id:string)=>id.toLowerCase());
  }else{
   holdId=String(input.holdId).toLowerCase();
   const timeline=(await c.query('SELECT id,hold_id,export_id,revision,action,actor_id,reason,request_id,record_kind,'+
    'export_captured_at,branch_ids,occurred_at,event_sha256 FROM roof_ops.tenant_data_export_audit_hold_event '+
    'WHERE tenant_id=$1 AND entity_id=$2 AND hold_id=$3 AND branch_ids <@ $4::uuid[] ORDER BY revision',
    [ctx.tenantId,ctx.entityId,holdId,branchIds])).rows.map(publicAuditHoldEvent);
   const latest=timeline.at(-1);if(!latest)return fail('NOT_FOUND',404,'Legal hold is unavailable in the current branch scope');
   if(latest.revision!==input.expectedRevision)return fail('REVISION_CONFLICT',409,'Legal hold changed; refresh before acting');
   if(timeline.some((event,index)=>event.revision!==index+1||event.holdId!==holdId||event.exportId!==latest.exportId))
    return fail('AUDIT_HOLD_INTEGRITY',503,'Legal-hold event sequence is inconsistent');
   const expectedAction:Record<string,AuditHoldAction>={approve:'hold_requested',reject:'hold_requested',request_release:'hold_approved',release:'release_requested'};
   if(latest.action!==expectedAction[String(action)])return fail('INVALID_STATE',409,'Legal hold is not in the required state for this action');
   if(action==='approve'||action==='reject'){
    if(actor.subject.toLowerCase()===timeline[0]!.actorId.toLowerCase())return fail('SEPARATE_REVIEWER_REQUIRED',403,'A different permitted reviewer must decide the hold request');
   }
   if(action==='release'&&actor.subject.toLowerCase()===latest.actorId.toLowerCase())
    return fail('SEPARATE_REVIEWER_REQUIRED',403,'A different permitted reviewer must release the hold');
   exportId=latest.exportId;recordKind=latest.recordKind;exportCapturedAt=latest.exportCapturedAt;sourceBranches=latest.branchIds;revision=latest.revision+1;
  }
  const actionMap:Record<string,AuditHoldAction>={request:'hold_requested',approve:'hold_approved',reject:'hold_rejected',request_release:'release_requested',release:'hold_released'};
  const eventAction=actionMap[String(action)];if(!eventAction)return fail('INVALID_REQUEST',400,'Unsupported legal-hold action');
  const id=randomUUID(),occurredAt=(await c.query('SELECT clock_timestamp() AS at')).rows[0].at;
  const base:Omit<AuditHoldEvent,'eventSha256'>={eventId:id,holdId,exportId,revision,action:eventAction,
   actorId:actor.subject.toLowerCase(),reason,requestId:ctx.requestId.toLowerCase(),recordKind,exportCapturedAt,
   branchIds:sourceBranches,occurredAt:(occurredAt instanceof Date?occurredAt:new Date(occurredAt)).toISOString()};
  const eventSha256=holdEventDigest(base);
  await c.query('INSERT INTO roof_ops.tenant_data_export_audit_hold_event(tenant_id,entity_id,id,hold_id,export_id,revision,action,'+
   'actor_id,reason,request_id,record_kind,export_captured_at,branch_ids,occurred_at,event_sha256) '+
   'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
   [ctx.tenantId,ctx.entityId,id,holdId,exportId,revision,base.action,base.actorId,reason,ctx.requestId,recordKind,exportCapturedAt,sourceBranches,occurredAt,eventSha256]);
  return {format:'roofus-tenant-export-audit-hold-command-v1',event:{...base,eventSha256},
   state:base.action==='hold_requested'?'awaiting_review':base.action==='hold_approved'?'active':base.action==='hold_rejected'?'rejected':base.action==='release_requested'?'release_awaiting_review':'released'};
 });
}

/** Recheck every requested kind together against one scoped snapshot. */
export async function workspaceCatalogCheck(pool:Pool,ctx:RequestContext,kinds:unknown){
 if(!Array.isArray(kinds)||kinds.length<1||kinds.length>3||kinds.some(k=>typeof k!=='string'||!Object.hasOwn(tables,k))||new Set(kinds).size!==kinds.length)return fail('INVALID_REQUEST',400,'Choose one or more distinct catalog kinds');
 const allowed=kinds as CatalogKind[];
 return withCatalogSnapshot(pool,ctx,async c=>{
  const scope=await currentAuthority(c,ctx,allowed),fingerprints:Partial<Record<CatalogKind,string>>={};
  for(const kind of allowed)fingerprints[kind]=await fingerprint(c,ctx,kind,scope.branchIds);
  return {scope,fingerprints};
 });
}

type ExportRetentionAction='schedule_proposed'|'schedule_approved'|'schedule_rejected';
type ExportRetentionEvent={eventId:string;scheduleId:string;scheduleVersion:number;revision:number;action:ExportRetentionAction;
 actorId:string;reason:string;requestId:string;policyReference:string;retentionDays:number;effectiveAt:string;
 supersedesScheduleId:string|null;branchIds:string[];occurredAt:string;eventSha256:string};
const retentionDigest=(event:Omit<ExportRetentionEvent,'eventSha256'>)=>
 createHash('sha256').update(JSON.stringify(event),'utf8').digest('hex');

function publicRetentionEvent(row:any):ExportRetentionEvent{
 const event:Omit<ExportRetentionEvent,'eventSha256'>={eventId:String(row.id).toLowerCase(),scheduleId:String(row.schedule_id).toLowerCase(),
  scheduleVersion:Number(row.schedule_version),revision:Number(row.revision),action:row.action as ExportRetentionAction,
  actorId:String(row.actor_id).toLowerCase(),reason:String(row.reason),requestId:String(row.request_id).toLowerCase(),
  policyReference:String(row.policy_reference),retentionDays:Number(row.retention_days),
  effectiveAt:(row.effective_at instanceof Date?row.effective_at:new Date(row.effective_at)).toISOString(),
  supersedesScheduleId:row.supersedes_schedule_id===null?null:String(row.supersedes_schedule_id).toLowerCase(),
  branchIds:(row.branch_ids as string[]).map(id=>id.toLowerCase()).sort(),
  occurredAt:(row.occurred_at instanceof Date?row.occurred_at:new Date(row.occurred_at)).toISOString()};
 const eventSha256=String(row.event_sha256);
 if(!uuidPattern.test(event.eventId)||!uuidPattern.test(event.scheduleId)||!uuidPattern.test(event.actorId)||!uuidPattern.test(event.requestId)||
  !Number.isSafeInteger(event.scheduleVersion)||event.scheduleVersion<1||!Number.isSafeInteger(event.revision)||![1,2].includes(event.revision)||
  !['schedule_proposed','schedule_approved','schedule_rejected'].includes(event.action)||event.reason.trim().length<10||event.reason.length>1000||
  !event.policyReference.trim()||event.policyReference.length>200||!Number.isSafeInteger(event.retentionDays)||event.retentionDays<1||event.retentionDays>36500||
  !Number.isFinite(Date.parse(event.effectiveAt))||!Number.isFinite(Date.parse(event.occurredAt))||!event.branchIds.length||
  event.branchIds.some(id=>!uuidPattern.test(id))||event.supersedesScheduleId!==null&&!uuidPattern.test(event.supersedesScheduleId)||
  !/^[a-f0-9]{64}$/.test(eventSha256)||retentionDigest(event)!==eventSha256)
  return fail('RETENTION_INTEGRITY',503,'Retention schedule event integrity check failed');
 return {...event,eventSha256};
}

async function currentAuditRetentionActor(c:PoolClient,ctx:RequestContext,grant:string|string[]){
 const actor=await currentAuditHoldActor(c,ctx,grant);
 const active=(await c.query('SELECT id FROM roof_ops.branch WHERE tenant_id=$1 AND entity_id=$2 AND disabled_at IS NULL ORDER BY id',
  [ctx.tenantId,ctx.entityId])).rows.map(row=>String(row.id).toLowerCase());
 if(!active.length||active.length!==actor.branchIds.length||active.some((id:string,index:number)=>id!==actor.branchIds[index]))
  return fail('TENANT_SCOPE_REQUIRED',403,'A tenant-wide retention administrator must have current access to every active branch');
 return {...actor,branchIds:active};
}

function retentionState(events:ExportRetentionEvent[]){
 const schedules=new Map<string,ExportRetentionEvent[]>();
 for(const event of events){const timeline=schedules.get(event.scheduleId)??[];timeline.push(event);schedules.set(event.scheduleId,timeline);}
 const ordered=[...schedules.values()].map(timeline=>timeline.sort((a,b)=>a.revision-b.revision))
  .sort((a,b)=>a[0]!.scheduleVersion-b[0]!.scheduleVersion);
 let approved:ExportRetentionEvent|null=null,pending:ExportRetentionEvent|null=null,version=0;const approvals:ExportRetentionEvent[]=[];
 for(const timeline of ordered){
  const proposal=timeline[0]!;
  if(proposal.action!=='schedule_proposed'||proposal.revision!==1||proposal.scheduleVersion!==version+1||
   timeline.length>2||timeline.some((event,index)=>event.revision!==index+1||event.scheduleVersion!==proposal.scheduleVersion||
    event.scheduleId!==proposal.scheduleId||event.policyReference!==proposal.policyReference||event.retentionDays!==proposal.retentionDays||
    event.effectiveAt!==proposal.effectiveAt||event.supersedesScheduleId!==proposal.supersedesScheduleId||
    JSON.stringify(event.branchIds)!==JSON.stringify(proposal.branchIds)))
   return fail('RETENTION_INTEGRITY',503,'Retention schedule version history is inconsistent');
  if(proposal.supersedesScheduleId!==(approved?.scheduleId??null))return fail('RETENTION_INTEGRITY',503,'Retention schedule succession is inconsistent');
  version=proposal.scheduleVersion;
  const decision=timeline[1];
  if(!decision){if(pending)return fail('RETENTION_INTEGRITY',503,'More than one schedule proposal is pending');pending=proposal;continue;}
  if(!['schedule_approved','schedule_rejected'].includes(decision.action)||decision.actorId===proposal.actorId)
   return fail('RETENTION_INTEGRITY',503,'Retention schedule decision is inconsistent');
  if(decision.action==='schedule_approved'){approved=decision;approvals.push(decision);}
 }
 const effective=approvals.filter(event=>Date.parse(event.effectiveAt)<=Date.now()).at(-1)??null;
 return {approvedSchedule:approved,effectiveSchedule:effective,pendingSchedule:pending,latestVersion:version};
}

const retentionColumns='id,schedule_id,schedule_version,revision,action,actor_id,reason,request_id,policy_reference,retention_days,effective_at,supersedes_schedule_id,branch_ids,occurred_at,event_sha256';
async function readRetentionEvents(c:PoolClient,ctx:RequestContext){
 const rows=(await c.query(`SELECT ${retentionColumns} FROM roof_ops.tenant_data_export_retention_event WHERE tenant_id=$1 AND entity_id=$2 ORDER BY schedule_version,revision`,
  [ctx.tenantId,ctx.entityId])).rows;
 const events=rows.map(publicRetentionEvent),state=retentionState(events);
 return {events,state};
}

async function retentionImpactPreview(c:PoolClient,ctx:RequestContext,schedule:ExportRetentionEvent|null){
 if(!schedule)return null;
 const row=(await c.query(`WITH latest_hold AS (
   SELECT DISTINCT ON (hold_id) hold_id,export_id,action FROM roof_ops.tenant_data_export_audit_hold_event
   WHERE tenant_id=$1 AND entity_id=$2 ORDER BY hold_id,revision DESC
  ),held AS (
   SELECT export_id,bool_or(action IN ('hold_approved','release_requested')) AS is_held FROM latest_hold GROUP BY export_id
  )
  SELECT count(*) FILTER (WHERE audit.captured_at <= greatest(clock_timestamp(),$3::timestamptz)-make_interval(days=>$4))::bigint AS beyond_duration,
   count(*) FILTER (WHERE audit.captured_at <= greatest(clock_timestamp(),$3::timestamptz)-make_interval(days=>$4) AND coalesce(held.is_held,false))::bigint AS held_conflicts
  FROM roof_ops.tenant_data_export_audit audit LEFT JOIN held ON held.export_id=audit.id
  WHERE audit.tenant_id=$1 AND audit.entity_id=$2`,[ctx.tenantId,ctx.entityId,schedule.effectiveAt,schedule.retentionDays])).rows[0];
 return {scheduleId:schedule.scheduleId,asOf:new Date(Math.max(Date.now(),Date.parse(schedule.effectiveAt))).toISOString(),
  beyondDurationCount:Number(row?.beyond_duration??0),heldConflictCount:Number(row?.held_conflicts??0)};
}

/** Tenant-wide, versioned audit-retention policy history. Approval only records policy; it never removes audit data. */
export async function tenantExportAuditRetentionHistory(pool:Pool,ctx:RequestContext,input:{limit?:unknown;cursor?:unknown}={}){
 if(input.limit!==undefined&&(typeof input.limit!=='string'||!/^[1-9]\d{0,2}$/.test(input.limit)||Number(input.limit)>500))
  return fail('INVALID_REQUEST',400,'Retention history limit must be 1 to 500');
 const limit=input.limit===undefined?100:Number(input.limit);
 let before:{occurredAt:string;id:string}|null=null;
 if(input.cursor!==undefined){
  if(typeof input.cursor!=='string'||!/^[A-Za-z0-9_-]{24,160}$/.test(input.cursor))return fail('INVALID_REQUEST',400,'Invalid retention history cursor');
  const match=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)\|([a-f0-9-]{36})$/i.exec(Buffer.from(input.cursor,'base64url').toString('utf8'));
  const occurredAt=match?.[1],eventId=match?.[2];
  if(!occurredAt||!eventId||!uuidPattern.test(eventId)||!Number.isFinite(Date.parse(occurredAt))||new Date(occurredAt).toISOString()!==occurredAt)
   return fail('INVALID_REQUEST',400,'Invalid retention history cursor');
  before={occurredAt,id:eventId.toLowerCase()};
 }
 return withCatalogSnapshot(pool,ctx,async c=>{
  const {branchIds}=await currentAuditRetentionActor(c,ctx,['tenant.audit:hold','tenant.audit:review']);
  const {events,state}=await readRetentionEvents(c,ctx);
  const page=events.filter(event=>!before||event.occurredAt<before.occurredAt||event.occurredAt===before.occurredAt&&event.eventId<before.id)
   .sort((a,b)=>b.occurredAt.localeCompare(a.occurredAt)||b.eventId.localeCompare(a.eventId)).slice(0,limit+1);
  const visible=page.slice(0,limit),last=visible.at(-1);
  const nextCursor=page.length>limit&&last?Buffer.from(last.occurredAt+'|'+last.eventId,'utf8').toString('base64url'):null;
  const impactPreview={effectiveSchedule:await retentionImpactPreview(c,ctx,state.effectiveSchedule),
   approvedSchedule:state.approvedSchedule?.scheduleId!==state.effectiveSchedule?.scheduleId?await retentionImpactPreview(c,ctx,state.approvedSchedule):null,
   pendingSchedule:await retentionImpactPreview(c,ctx,state.pendingSchedule)};
  return {format:'roofus-tenant-export-retention-v1',events:visible,nextCursor,...state,impactPreview,
   scope:{tenantId:ctx.tenantId.toLowerCase(),entityId:ctx.entityId.toLowerCase(),branchIds}};
 });
}

/** A bounded metadata-only exception list for a current retention schedule. It never deletes or modifies source audit entries. */
export async function tenantExportAuditRetentionPreview(pool:Pool,ctx:RequestContext,input:{scheduleId?:unknown;limit?:unknown;cursor?:unknown;snapshotAt?:unknown}={}){
 if(typeof input.scheduleId!=='string'||!uuidPattern.test(input.scheduleId))return fail('INVALID_REQUEST',400,'A current retention schedule identifier is required');
 if(input.limit!==undefined&&(typeof input.limit!=='string'||!/^[1-9]\d{0,2}$/.test(input.limit)||Number(input.limit)>200))
  return fail('INVALID_REQUEST',400,'Retention impact page limit must be 1 to 200');
 const limit=input.limit===undefined?100:Number(input.limit),scheduleId=input.scheduleId.toLowerCase();
 let cursor:string|null=null;
 if(input.cursor!==undefined){if(typeof input.cursor!=='string'||!uuidPattern.test(input.cursor))return fail('INVALID_REQUEST',400,'Invalid retention impact cursor');cursor=input.cursor.toLowerCase();}
 if(cursor!==null&&input.snapshotAt===undefined)return fail('INVALID_REQUEST',400,'Retention impact continuation requires its original snapshot');
 if(input.snapshotAt!==undefined&&(typeof input.snapshotAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.snapshotAt)||
  !Number.isFinite(Date.parse(input.snapshotAt))||new Date(input.snapshotAt).toISOString()!==input.snapshotAt))
  return fail('INVALID_REQUEST',400,'Invalid retention impact snapshot');
 return withCatalogSnapshot(pool,ctx,async c=>{
  const {branchIds}=await currentAuditRetentionActor(c,ctx,['tenant.audit:hold','tenant.audit:review']);
  const {state}=await readRetentionEvents(c,ctx);
  const schedule=[state.effectiveSchedule,state.approvedSchedule,state.pendingSchedule].find(event=>event?.scheduleId===scheduleId);
  if(!schedule)return fail('NOT_FOUND',404,'Retention schedule is no longer current');
  const transactionAt=(await c.query('SELECT transaction_timestamp() AS at')).rows[0].at;
  const currentAt=transactionAt instanceof Date?transactionAt.getTime():Date.parse(transactionAt);
  const snapshotAt=typeof input.snapshotAt==='string'?input.snapshotAt:new Date(currentAt).toISOString();
  if(Date.parse(snapshotAt)>currentAt)return fail('INVALID_REQUEST',400,'Retention impact snapshot cannot be in the future');
  const asOf=new Date(Math.max(Date.parse(snapshotAt),Date.parse(schedule.effectiveAt))).toISOString();
  const [counts,rows]=await Promise.all([
   c.query(`WITH latest_hold AS (
     SELECT DISTINCT ON (hold_id) hold_id,export_id,action FROM roof_ops.tenant_data_export_audit_hold_event
     WHERE tenant_id=$1 AND entity_id=$2 AND occurred_at<=$5::timestamptz ORDER BY hold_id,revision DESC
    ),held AS (
     SELECT export_id,bool_or(action IN ('hold_approved','release_requested')) AS is_held FROM latest_hold GROUP BY export_id
    )
    SELECT count(*)::bigint AS total_count,count(*) FILTER (WHERE coalesce(held.is_held,false))::bigint AS held_conflict_count
    FROM roof_ops.tenant_data_export_audit audit LEFT JOIN held ON held.export_id=audit.id
    WHERE audit.tenant_id=$1 AND audit.entity_id=$2 AND audit.captured_at<=$3::timestamptz - make_interval(days => $4)
     AND audit.captured_at<=$5::timestamptz`,[ctx.tenantId,ctx.entityId,asOf,schedule.retentionDays,snapshotAt]),
   c.query(`WITH latest_hold AS (
     SELECT DISTINCT ON (hold_id) hold_id,export_id,action FROM roof_ops.tenant_data_export_audit_hold_event
     WHERE tenant_id=$1 AND entity_id=$2 AND occurred_at<=$5::timestamptz ORDER BY hold_id,revision DESC
    ),held AS (
     SELECT export_id,bool_or(action IN ('hold_approved','release_requested')) AS is_held FROM latest_hold GROUP BY export_id
    )
    SELECT audit.id,audit.record_kind,audit.captured_at,audit.branch_ids,coalesce(held.is_held,false) AS is_held
    FROM roof_ops.tenant_data_export_audit audit LEFT JOIN held ON held.export_id=audit.id
    WHERE audit.tenant_id=$1 AND audit.entity_id=$2 AND audit.captured_at<=$3::timestamptz - make_interval(days => $4)
     AND audit.captured_at<=$5::timestamptz AND ($6::uuid IS NULL OR audit.id<$6::uuid)
    ORDER BY audit.id DESC LIMIT $7`,[ctx.tenantId,ctx.entityId,asOf,schedule.retentionDays,snapshotAt,cursor,limit+1])
  ]);
  const items=rows.rows.slice(0,limit).map(row=>({exportId:String(row.id).toLowerCase(),kind:row.record_kind as CatalogKind,
   capturedAt:(row.captured_at instanceof Date?row.captured_at:new Date(row.captured_at)).toISOString(),
   branchIds:(row.branch_ids as string[]).map(id=>id.toLowerCase()).sort(),legalHoldActive:row.is_held===true}));
  if(items.some(item=>!uuidPattern.test(item.exportId)||!['customers','properties','jobs'].includes(item.kind)||
   !Number.isFinite(Date.parse(item.capturedAt))||!item.branchIds.length||item.branchIds.some(id=>!uuidPattern.test(id))))
   return fail('RETENTION_PREVIEW_INTEGRITY',503,'Retention impact preview could not be verified');
  const nextCursor=rows.rows.length>limit?items.at(-1)?.exportId??null:null;
  return {format:'roofus-tenant-export-retention-preview-v1',schedule:{scheduleId:schedule.scheduleId,scheduleVersion:schedule.scheduleVersion,
    retentionDays:schedule.retentionDays,effectiveAt:schedule.effectiveAt,policyReference:schedule.policyReference},asOf,snapshotAt,
   totalCount:Number(counts.rows[0]?.total_count??0),heldConflictCount:Number(counts.rows[0]?.held_conflict_count??0),items,nextCursor,
   scope:{tenantId:ctx.tenantId.toLowerCase(),entityId:ctx.entityId.toLowerCase(),branchIds}};
 });
}

/** Propose and independently review a tenant-wide audit-retention schedule. No purge operation is performed. */
export async function tenantExportAuditRetentionCommand(pool:Pool,ctx:RequestContext,raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('INVALID_REQUEST',400,'Retention schedule action required');
 const input=raw as Record<string,unknown>,action=input.action;
 if(!['propose','approve','reject'].includes(String(action)))return fail('INVALID_REQUEST',400,'Unsupported retention schedule action');
 const proposing=action==='propose',keys=proposing?['action','retentionDays','effectiveAt','policyReference','supersedesScheduleId','reason']:
  ['action','scheduleId','expectedRevision','reason'];
 if(Object.keys(input).some(key=>!keys.includes(key))||keys.some(key=>!(key in input)))return fail('INVALID_REQUEST',400,'Unexpected or missing retention schedule fields');
 if(typeof input.reason!=='string'||input.reason.trim().length<10||input.reason.trim().length>1000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(input.reason))
  return fail('INVALID_REQUEST',400,'A plain-language reason between 10 and 1000 characters is required');
 const reason=input.reason.trim();
 if(!uuidPattern.test(ctx.requestId))return fail('INVALID_REQUEST',400,'A valid request identifier is required');
 let retentionDays:number|undefined,effectiveAt:string|undefined,policyReference:string|undefined,supersedesScheduleId:string|null|undefined;
 if(proposing){
  retentionDays=Number(input.retentionDays);
  if(!Number.isSafeInteger(retentionDays)||retentionDays<1||retentionDays>36500||
   typeof input.effectiveAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.effectiveAt)||
   !Number.isFinite(Date.parse(input.effectiveAt))||new Date(input.effectiveAt).toISOString()!==input.effectiveAt||
   typeof input.policyReference!=='string'||!input.policyReference.trim()||input.policyReference.trim().length>200||/[\x00-\x1f\x7f]/.test(input.policyReference)||
   !(input.supersedesScheduleId===null||typeof input.supersedesScheduleId==='string'&&uuidPattern.test(input.supersedesScheduleId)))
   return fail('INVALID_REQUEST',400,'A retention duration, future effective date, policy reference, and current schedule reference are required');
  policyReference=input.policyReference.trim();effectiveAt=input.effectiveAt;supersedesScheduleId=typeof input.supersedesScheduleId==='string'?input.supersedesScheduleId.toLowerCase():null;
 }else if(typeof input.scheduleId!=='string'||!uuidPattern.test(input.scheduleId)||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision!==1)
  return fail('INVALID_REQUEST',400,'A pending schedule identifier and current revision are required');
 const grant=proposing?'tenant.audit:hold':'tenant.audit:review';
 return withAuditCommand(pool,ctx,async c=>{
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['tenant-export-audit-retention',ctx.tenantId,ctx.entityId])]);
  const {actor,branchIds}=await currentAuditRetentionActor(c,ctx,grant);
  const {events,state}=await readRetentionEvents(c,ctx);
  if(proposing){
   if(state.pendingSchedule)return fail('RETENTION_REVIEW_PENDING',409,'Resolve the pending schedule before proposing another');
   if(supersedesScheduleId!==(state.approvedSchedule?.scheduleId??null))return fail('RETENTION_SCHEDULE_CHANGED',409,'The approved schedule changed; refresh and propose against the current version');
   const now=(await c.query('SELECT clock_timestamp() AS at')).rows[0].at as Date;
   if(Date.parse(effectiveAt!)<=now.getTime())return fail('INVALID_REQUEST',400,'The effective date must be in the future');
   const scheduleId=randomUUID(),scheduleVersion=state.latestVersion+1,occurredAt=now;
   return insertRetentionEvent(c,ctx,{scheduleId,scheduleVersion,revision:1,action:'schedule_proposed',actorId:actor.subject.toLowerCase(),reason,
    policyReference:policyReference!,retentionDays:retentionDays!,effectiveAt:effectiveAt!,supersedesScheduleId:supersedesScheduleId!,branchIds,occurredAt});
  }
  const timeline=events.filter(event=>event.scheduleId===String(input.scheduleId).toLowerCase());
  const proposal=timeline.at(-1);
  if(!proposal||proposal.action!=='schedule_proposed'||proposal.revision!==1)return fail('NOT_FOUND',404,'Pending retention schedule is unavailable');
  if(actor.subject.toLowerCase()===proposal.actorId)return fail('SEPARATE_REVIEWER_REQUIRED',403,'A different permitted reviewer must decide the schedule');
  if(state.pendingSchedule?.scheduleId!==proposal.scheduleId)return fail('INVALID_STATE',409,'The retention schedule is not the current pending proposal');
  if(action==='approve'&&proposal.supersedesScheduleId!==(state.approvedSchedule?.scheduleId??null))return fail('RETENTION_SCHEDULE_CHANGED',409,'The approved schedule changed; refresh before approving');
  const now=(await c.query('SELECT clock_timestamp() AS at')).rows[0].at as Date;
  if(action==='approve'&&Date.parse(proposal.effectiveAt)<=now.getTime())return fail('SCHEDULE_EFFECTIVE_DATE_PASSED',409,'The effective date passed; prepare a new schedule version');
  const decision:ExportRetentionAction=action==='approve'?'schedule_approved':'schedule_rejected';
  return insertRetentionEvent(c,ctx,{scheduleId:proposal.scheduleId,scheduleVersion:proposal.scheduleVersion,revision:2,action:decision,
   actorId:actor.subject.toLowerCase(),reason,policyReference:proposal.policyReference,retentionDays:proposal.retentionDays,effectiveAt:proposal.effectiveAt,
   supersedesScheduleId:proposal.supersedesScheduleId,branchIds:proposal.branchIds,occurredAt:now});
 });
}

async function insertRetentionEvent(c:PoolClient,ctx:RequestContext,event:Omit<ExportRetentionEvent,'eventId'|'requestId'|'eventSha256'|'occurredAt'>&{occurredAt:Date|string}){
 const base:Omit<ExportRetentionEvent,'eventSha256'>={eventId:randomUUID(),scheduleId:event.scheduleId,scheduleVersion:event.scheduleVersion,
  revision:event.revision,action:event.action,actorId:event.actorId,reason:event.reason,requestId:ctx.requestId.toLowerCase(),
  policyReference:event.policyReference,retentionDays:event.retentionDays,effectiveAt:event.effectiveAt,
  supersedesScheduleId:event.supersedesScheduleId,branchIds:event.branchIds,
  occurredAt:(event.occurredAt instanceof Date?event.occurredAt:new Date(event.occurredAt)).toISOString()};
 const eventSha256=retentionDigest(base);
 await c.query('INSERT INTO roof_ops.tenant_data_export_retention_event(tenant_id,entity_id,id,schedule_id,schedule_version,revision,action,actor_id,reason,request_id,'+
  'policy_reference,retention_days,effective_at,supersedes_schedule_id,branch_ids,occurred_at,event_sha256) '+
  'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',
  [ctx.tenantId,ctx.entityId,base.eventId,base.scheduleId,base.scheduleVersion,base.revision,base.action,base.actorId,base.reason,base.requestId,
   base.policyReference,base.retentionDays,base.effectiveAt,base.supersedesScheduleId,base.branchIds,base.occurredAt,eventSha256]);
 return {format:'roofus-tenant-export-retention-command-v1',event:{...base,eventSha256},
  state:base.action==='schedule_proposed'?'awaiting_review':base.action==='schedule_approved'?'approved':'rejected'};
}
