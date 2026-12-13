import {REVIEW_REQUEST_BYTES,REVIEW_BATCH_ROWS} from './receipt-overlap-review.mjs';

import {businessSearchKinds} from './business-search-kinds.mjs';
export class WorkspaceError extends Error {
  constructor(status,message,code){super(message);this.status=status;this.code=code;}
}
const kind=value=>{if(!['customers','properties','jobs'].includes(value))throw new WorkspaceError(400,'Invalid record type');return value;};
const id=value=>{if(typeof value!=='string'||!/^[a-f0-9-]{36}$/i.test(value))throw new WorkspaceError(400,'Invalid record identifier');return value;};
const catalogUuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const isoDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00.000Z'))&&new Date(value+'T00:00:00.000Z').toISOString().slice(0,10)===value;
function catalogScope(value){
  if(!value||!catalogUuid(value.subject)||!catalogUuid(value.tenantId)||!catalogUuid(value.entityId)||!Array.isArray(value.branchIds)||!value.branchIds.every(catalogUuid)||!Array.isArray(value.grants)||!value.grants.every(g=>typeof g==='string'&&g.length>0))throw new WorkspaceError(503,'The workspace access scope could not be verified.');
  return JSON.stringify([value.subject.toLowerCase(),value.tenantId.toLowerCase(),value.entityId.toLowerCase(),[...new Set(value.branchIds.map(x=>x.toLowerCase()))].sort(),[...new Set(value.grants)].sort()]);
}
// Unlike the UUID tenant/entity/branch IDs, the authenticated subject is an
// opaque identifier and must not be folded or normalized.
function collectionScope(value){
  catalogScope(value);
  return JSON.stringify([value.subject,value.tenantId.toLowerCase(),value.entityId.toLowerCase(),[...value.branchIds].map(x=>x.toLowerCase()).sort(),[...value.grants].sort()]);
}
function validateCatalogPage(page,type,expected,authority,cursor,limit){
  if(catalogScope(page?.scope)!==authority)throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
  if(!Array.isArray(page?.records)||page.records.length>limit||!(page.nextCursor===null||catalogUuid(page.nextCursor))||typeof page.catalogFingerprint!=='string'||!/^[0-9a-f]{64}$/.test(page.catalogFingerprint))throw new WorkspaceError(503,'The workspace returned an invalid record page.');
  const tenant=expected.tenantId.toLowerCase(),entity=expected.entityId.toLowerCase(),branches=new Set(expected.branchIds.map(x=>x.toLowerCase()));let previous=cursor;
  for(const record of page.records){
    if(!record||!catalogUuid(record.id)||!catalogUuid(record.tenantId)||record.tenantId.toLowerCase()!==tenant||!catalogUuid(record.entityId)||record.entityId.toLowerCase()!==entity||!Number.isSafeInteger(record.revision)||record.revision<1||['jobs','leads'].includes(type)&&(!catalogUuid(record.branchId)||!branches.has(record.branchId.toLowerCase()))||previous&&record.id.toLowerCase()<=previous)throw new WorkspaceError(503,'The workspace returned an invalid record page.');
    previous=record.id.toLowerCase();
  }
  if(page.nextCursor!==null&&(!page.records.length||page.nextCursor.toLowerCase()!==previous))throw new WorkspaceError(503,'The workspace returned an invalid record cursor.');
}
function validateTenantExportAuditPage(page,context,limit){
  const scope=page?.scope,branches=new Set(context.branchIds.map(value=>value.toLowerCase()));
  if(page?.format!=='roofus-tenant-export-audit-v1'||!Array.isArray(page.events)||page.events.length>limit||
    !(page.nextCursor===null||typeof page.nextCursor==='string'&&/^[A-Za-z0-9_-]{24,160}$/.test(page.nextCursor))||
    !scope||scope.tenantId?.toLowerCase()!==context.tenantId.toLowerCase()||
    scope.entityId?.toLowerCase()!==context.entityId.toLowerCase()||!Array.isArray(scope.branchIds)||
    scope.branchIds.some(value=>!catalogUuid(value)||!branches.has(value.toLowerCase())))throw new WorkspaceError(503,'The export history could not be verified.');
  let previous=null;const seen=new Set();
  for(const event of page.events){
    const captured=Date.parse(event?.capturedAt),idValue=event?.exportId?.toLowerCase();
    if(!event||!catalogUuid(event.exportId)||!catalogUuid(event.actorId)||!catalogUuid(event.requestId)||
      !['customers','properties','jobs'].includes(event.kind)||!(event.afterId===null||catalogUuid(event.afterId))||
      !(event.nextRecordId===null||catalogUuid(event.nextRecordId))||!Number.isSafeInteger(event.pageLimit)||event.pageLimit<1||event.pageLimit>500||
      !Number.isSafeInteger(event.recordCount)||event.recordCount<0||event.recordCount>event.pageLimit||
      typeof event.contentSha256!=='string'||!/^[a-f0-9]{64}$/.test(event.contentSha256)||
      typeof event.catalogFingerprint!=='string'||!/^[a-f0-9]{64}$/.test(event.catalogFingerprint)||
      !Array.isArray(event.branchIds)||!event.branchIds.length||event.branchIds.some(value=>!catalogUuid(value)||!branches.has(value.toLowerCase()))||
      !Number.isFinite(captured)||new Date(captured).toISOString()!==event.capturedAt||seen.has(idValue)||
      previous&&(captured>previous.captured||captured===previous.captured&&idValue>=previous.id))
      throw new WorkspaceError(503,'The export history contained invalid or out-of-scope evidence.');
    seen.add(idValue);previous={captured,id:idValue};
  }
  if(page.nextCursor!==null&&page.events.length!==limit)throw new WorkspaceError(503,'The export history cursor could not be verified.');
  return page;
}
function validateTenantExportAuditHoldPage(page,context,limit){
  const scope=page?.scope,branches=new Set(context.branchIds.map(value=>value.toLowerCase()));
  if(page?.format!=='roofus-tenant-export-audit-holds-v1'||!Array.isArray(page.events)||page.events.length>limit||
    !(page.nextCursor===null||typeof page.nextCursor==='string'&&/^[A-Za-z0-9_-]{24,160}$/.test(page.nextCursor))||
    !scope||scope.tenantId?.toLowerCase()!==context.tenantId.toLowerCase()||scope.entityId?.toLowerCase()!==context.entityId.toLowerCase()||
    !Array.isArray(scope.branchIds)||scope.branchIds.some(value=>!catalogUuid(value)||!branches.has(value.toLowerCase())))
    throw new WorkspaceError(503,'The legal-hold history could not be verified.');
  let previous=null;const seen=new Set(),actions=['hold_requested','hold_approved','hold_rejected','release_requested','hold_released'];
  for(const event of page.events){
    const occurred=Date.parse(event?.occurredAt),captured=Date.parse(event?.exportCapturedAt),idValue=event?.eventId?.toLowerCase();
    if(!event||!catalogUuid(event.eventId)||!catalogUuid(event.holdId)||!catalogUuid(event.exportId)||!catalogUuid(event.actorId)||!catalogUuid(event.requestId)||
      !Number.isSafeInteger(event.revision)||event.revision<1||!actions.includes(event.action)||
      typeof event.reason!=='string'||event.reason.trim().length<10||event.reason.length>1000||
      !['customers','properties','jobs'].includes(event.recordKind)||!Array.isArray(event.branchIds)||!event.branchIds.length||
      event.branchIds.some(value=>!catalogUuid(value)||!branches.has(value.toLowerCase()))||
      !Number.isFinite(occurred)||new Date(occurred).toISOString()!==event.occurredAt||!Number.isFinite(captured)||new Date(captured).toISOString()!==event.exportCapturedAt||
      typeof event.eventSha256!=='string'||!/^[a-f0-9]{64}$/.test(event.eventSha256)||seen.has(idValue)||
      previous&&(occurred>previous.occurred||occurred===previous.occurred&&idValue>=previous.id))
      throw new WorkspaceError(503,'The legal-hold history contained invalid or out-of-scope evidence.');
    seen.add(idValue);previous={occurred,id:idValue};
  }
  if(page.nextCursor!==null&&page.events.length!==limit)throw new WorkspaceError(503,'The legal-hold history cursor could not be verified.');
  return page;
}
function validTenantExportRetentionEvent(event,latestVersion){
  const occurred=Date.parse(event?.occurredAt),effective=Date.parse(event?.effectiveAt);
  return !!event&&catalogUuid(event.eventId)&&catalogUuid(event.scheduleId)&&catalogUuid(event.actorId)&&catalogUuid(event.requestId)&&
    Number.isSafeInteger(event.scheduleVersion)&&event.scheduleVersion>=1&&event.scheduleVersion<=latestVersion&&
    Number.isSafeInteger(event.revision)&&[1,2].includes(event.revision)&&['schedule_proposed','schedule_approved','schedule_rejected'].includes(event.action)&&
    typeof event.reason==='string'&&event.reason.trim().length>=10&&event.reason.length<=1000&&
    typeof event.policyReference==='string'&&!!event.policyReference.trim()&&event.policyReference.length<=200&&
    Number.isSafeInteger(event.retentionDays)&&event.retentionDays>=1&&event.retentionDays<=36500&&
    Number.isFinite(occurred)&&new Date(occurred).toISOString()===event.occurredAt&&Number.isFinite(effective)&&new Date(effective).toISOString()===event.effectiveAt&&
    (event.supersedesScheduleId===null||catalogUuid(event.supersedesScheduleId))&&Array.isArray(event.branchIds)&&event.branchIds.length>0&&event.branchIds.every(catalogUuid)&&
    typeof event.eventSha256==='string'&&/^[a-f0-9]{64}$/.test(event.eventSha256);
}
function validateTenantExportRetentionPreview(page,context,limit,cursor){
  const scope=page?.scope,expected=[...context.branchIds].map(value=>value.toLowerCase()).sort();
  if(page?.format!=='roofus-tenant-export-retention-preview-v1'||!page.schedule||!catalogUuid(page.schedule.scheduleId)||
    !Number.isSafeInteger(page.schedule.scheduleVersion)||page.schedule.scheduleVersion<1||
    !Number.isSafeInteger(page.schedule.retentionDays)||page.schedule.retentionDays<1||page.schedule.retentionDays>36500||
    typeof page.schedule.policyReference!=='string'||!page.schedule.policyReference.trim()||page.schedule.policyReference.length>200||
    typeof page.schedule.effectiveAt!=='string'||!Number.isFinite(Date.parse(page.schedule.effectiveAt))||
    new Date(page.schedule.effectiveAt).toISOString()!==page.schedule.effectiveAt||
    typeof page.asOf!=='string'||!Number.isFinite(Date.parse(page.asOf))||new Date(page.asOf).toISOString()!==page.asOf||
    typeof page.snapshotAt!=='string'||!Number.isFinite(Date.parse(page.snapshotAt))||new Date(page.snapshotAt).toISOString()!==page.snapshotAt||
    !Number.isSafeInteger(page.totalCount)||page.totalCount<0||!Number.isSafeInteger(page.heldConflictCount)||page.heldConflictCount<0||
    page.heldConflictCount>page.totalCount||!Array.isArray(page.items)||page.items.length>limit||
    !(page.nextCursor===null||catalogUuid(page.nextCursor))||
    !scope||scope.tenantId?.toLowerCase()!==context.tenantId.toLowerCase()||scope.entityId?.toLowerCase()!==context.entityId.toLowerCase()||
    !Array.isArray(scope.branchIds)||!scope.branchIds.every(catalogUuid)||JSON.stringify([...scope.branchIds].map(value=>value.toLowerCase()).sort())!==JSON.stringify(expected))
    throw new WorkspaceError(503,'The retention impact preview could not be verified.');
  let previous=cursor?.toLowerCase()??null;const seen=new Set();
  for(const item of page.items){
    const captured=Date.parse(item?.capturedAt),idValue=item?.exportId?.toLowerCase();
    if(!item||!catalogUuid(item.exportId)||!['customers','properties','jobs'].includes(item.kind)||
      !Number.isFinite(captured)||new Date(captured).toISOString()!==item.capturedAt||!Array.isArray(item.branchIds)||!item.branchIds.length||
      !item.branchIds.every(catalogUuid)||typeof item.legalHoldActive!=='boolean'||seen.has(idValue)||previous&&idValue>=previous)
      throw new WorkspaceError(503,'The retention impact preview contains invalid or repeated audit entries.');
    seen.add(idValue);previous=idValue;
  }
  if(page.items.length>page.totalCount||page.nextCursor!==null&&(!page.items.length||page.nextCursor!==page.items.at(-1).exportId)||
    cursor!==undefined&&page.items.some(item=>item.exportId.toLowerCase()>=cursor.toLowerCase()))
    throw new WorkspaceError(503,'The retention impact page cursor could not be verified.');
  return page;
}
function validateTenantExportRetentionPage(page,context,limit){
  const scope=page?.scope,expected=[...context.branchIds].map(value=>value.toLowerCase()).sort();
  if(page?.format!=='roofus-tenant-export-retention-v1'||!Array.isArray(page.events)||page.events.length>limit||
    !(page.nextCursor===null||typeof page.nextCursor==='string'&&/^[A-Za-z0-9_-]{24,160}$/.test(page.nextCursor))||
    !scope||scope.tenantId?.toLowerCase()!==context.tenantId.toLowerCase()||scope.entityId?.toLowerCase()!==context.entityId.toLowerCase()||
    !Array.isArray(scope.branchIds)||!scope.branchIds.every(catalogUuid)||JSON.stringify([...scope.branchIds].map(value=>value.toLowerCase()).sort())!==JSON.stringify(expected)||
    !Number.isSafeInteger(page.latestVersion)||page.latestVersion<0||!(page.approvedSchedule===null||page.approvedSchedule&&catalogUuid(page.approvedSchedule.scheduleId))||
    !(page.effectiveSchedule===null||page.effectiveSchedule&&catalogUuid(page.effectiveSchedule.scheduleId))||
    !(page.pendingSchedule===null||page.pendingSchedule&&catalogUuid(page.pendingSchedule.scheduleId)))
    throw new WorkspaceError(503,'The retention schedule could not be verified.');
  let previous=null;const seen=new Set();
  for(const event of page.events){
    const occurred=Date.parse(event?.occurredAt),idValue=event?.eventId?.toLowerCase();
    if(!validTenantExportRetentionEvent(event,page.latestVersion)||seen.has(idValue)||
      previous&&(occurred>previous.occurred||occurred===previous.occurred&&idValue>=previous.id))
      throw new WorkspaceError(503,'The retention schedule contained invalid or out-of-scope evidence.');
    seen.add(idValue);previous={occurred,id:idValue};
  }
  for(const [key,summary] of Object.entries({approvedSchedule:page.approvedSchedule,effectiveSchedule:page.effectiveSchedule,pendingSchedule:page.pendingSchedule}))if(summary&&
    (!validTenantExportRetentionEvent(summary,page.latestVersion)||key==='pendingSchedule'&&summary.action!=='schedule_proposed'||
      key!=='pendingSchedule'&&summary.action!=='schedule_approved'))
    throw new WorkspaceError(503,'The approved or pending schedule could not be verified.');
  const previews=page.impactPreview;
  if(!previews||!['effectiveSchedule','approvedSchedule','pendingSchedule'].every(key=>{
    const preview=previews[key],schedule=page[key];
    return preview===null||preview&&schedule&&preview.scheduleId===schedule.scheduleId&&Number.isSafeInteger(preview.beyondDurationCount)&&preview.beyondDurationCount>=0&&
      Number.isSafeInteger(preview.heldConflictCount)&&preview.heldConflictCount>=0&&preview.heldConflictCount<=preview.beyondDurationCount&&
      typeof preview.asOf==='string'&&Number.isFinite(Date.parse(preview.asOf))&&new Date(preview.asOf).toISOString()===preview.asOf;
  }))throw new WorkspaceError(503,'The retention impact preview could not be verified.');
  if(page.nextCursor!==null&&page.events.length!==limit)throw new WorkspaceError(503,'The retention schedule cursor could not be verified.');
  return page;
}
const documentPath=(recordId,type)=>{if(!['jobs','inspections'].includes(type))throw new WorkspaceError(400,'Invalid document owner');return `/v1/${type}/${id(recordId)}/documents`;};
export class WorkspaceApi {
  #pendingServiceWrites=new Map();
  pendingServiceWrites(ctx,jobId){
    const scope=JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,jobId]);
    return [...this.#pendingServiceWrites.values()].filter(item=>item.scope===scope);
  }
  retainServiceWrite(ctx,jobId,ticketId,kind,payload,ticketNumber=null){
    if(this.pendingServiceWrites(ctx,jobId).some(item=>item.ticketId===ticketId))
      throw new WorkspaceError(409,'Recover the pending save for this ticket before entering another.');
    const entry={scope:JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,jobId]),ticketId,ticketNumber,kind,payload,key:crypto.randomUUID()};
    this.#pendingServiceWrites.set(entry.key,entry);return entry;
  }
  finishServiceWrite(entry){if(entry)this.#pendingServiceWrites.delete(entry.key);}
  #fetch;#csrf;#authority;#latestCollectionScope;#initialListSession;#epoch=0;#lifetime=new AbortController();
  constructor(fetcher=globalThis.fetch.bind(globalThis)){this.#fetch=fetcher;}
  clear(){this.#pendingServiceWrites.clear();this.#csrf=undefined;this.#authority=undefined;this.#latestCollectionScope=undefined;this.#initialListSession=undefined;this.#epoch++;this.#lifetime.abort();this.#lifetime=new AbortController();}
  async request(path,{method='GET',body,headers={},binary=false,rawResponse=false,signal,timeoutMs=30000}={}){
    const epoch=this.#epoch;let response;
    try{response=await this.#fetch(path,{method,body,headers,credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(timeoutMs),this.#lifetime.signal,...(signal?[signal]:[])])});}
    catch{if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');if(signal?.aborted)throw new WorkspaceError(499,'Workspace loading was canceled.');throw new WorkspaceError(503,'The workspace service is unavailable. Please retry.');}
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    if(response.status===204)return null;
    if(rawResponse&&response.ok)return response;
    if(binary&&response.ok){const blob=await response.blob();if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');return blob;}
    if(!response.headers.get('content-type')?.includes('application/json'))throw new WorkspaceError(503,'The workspace service is unavailable. Please retry.');
    let data;try{data=await response.json();}catch{throw new WorkspaceError(503,'The workspace returned an invalid response. Please retry.');}
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    if(!response.ok){if(response.status===401)this.clear();throw new WorkspaceError(response.status,data.message??'The request could not be completed.',data.error);}
    return data;
  }
  async session({signal}={}){
    const epoch=this.#epoch,data=await this.request('/auth/session',{signal}),ctx=data?.context;
    if(!ctx||typeof ctx.subject!=='string'||typeof ctx.tenantId!=='string'||typeof ctx.entityId!=='string'||!Array.isArray(ctx.grants)||!Array.isArray(ctx.branchIds)||typeof data.csrfToken!=='string')throw new WorkspaceError(503,'The workspace session could not be verified.');
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    const authority=JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId]);
    if(this.#authority!==undefined&&this.#authority!==authority){this.clear();throw new WorkspaceError(401,'Your workspace changed. Sign in again.');}
    this.#authority=authority;this.#csrf=data.csrfToken;
    try{this.#latestCollectionScope=collectionScope(ctx);}catch{this.#latestCollectionScope=undefined;}
    return ctx;
  }
  #initialListAuthority(){
    if(this.#initialListSession)return this.#initialListSession;
    const pending=this.session();this.#initialListSession=pending;
    const release=()=>{if(this.#initialListSession===pending)this.#initialListSession=undefined;};
    void pending.then(release,release);
    return pending;
  }
  async mutate(path,{method='POST',payload,headers={},file,signal}={}){
    await this.session({signal});return this.request(path,{method,headers:{'x-csrf-token':this.#csrf,...(file?{'content-type':'application/octet-stream'}:payload!==undefined?{'content-type':'application/json'}:{}),...headers},body:file??(payload===undefined?undefined:JSON.stringify(payload)),signal});
  }
  tenantEntitlements({signal}={}){return this.request('/v1/tenant/entitlements',{signal});}
  async tenantExportAudit({limit=50,cursor,signal}={}){
    if(!Number.isSafeInteger(limit)||limit<1||limit>500||cursor!==undefined&&
      (typeof cursor!=='string'||!/^[A-Za-z0-9_-]{24,160}$/.test(cursor)))
      throw new WorkspaceError(400,'The export history page could not be requested.');
    const context=await this.session({signal}),query=new URLSearchParams({limit:String(limit)});
    if(cursor!==undefined)query.set('cursor',cursor);
    return validateTenantExportAuditPage(await this.request('/v1/tenant/export-audit?'+query.toString(),{signal}),context,limit);
  }
  async tenantExportAuditHolds({limit=50,cursor,signal}={}){
    if(!Number.isSafeInteger(limit)||limit<1||limit>500||cursor!==undefined&&
      (typeof cursor!=='string'||!/^[A-Za-z0-9_-]{24,160}$/.test(cursor)))
      throw new WorkspaceError(400,'The legal-hold history page could not be requested.');
    const context=await this.session({signal}),query=new URLSearchParams({limit:String(limit)});
    if(cursor!==undefined)query.set('cursor',cursor);
    return validateTenantExportAuditHoldPage(await this.request('/v1/tenant/export-audit/holds?'+query.toString(),{signal}),context,limit);
  }
  async tenantExportAuditRetention({limit=50,cursor,signal}={}){
    if(!Number.isSafeInteger(limit)||limit<1||limit>500||cursor!==undefined&&
      (typeof cursor!=='string'||!/^[A-Za-z0-9_-]{24,160}$/.test(cursor)))
      throw new WorkspaceError(400,'The retention schedule page could not be requested.');
    const context=await this.session({signal}),query=new URLSearchParams({limit:String(limit)});
    if(cursor!==undefined)query.set('cursor',cursor);
    return validateTenantExportRetentionPage(await this.request('/v1/tenant/export-audit/retention?'+query.toString(),{signal}),context,limit);
  }
  async tenantExportAuditRetentionPreview({scheduleId,limit=100,cursor,snapshotAt,priorPage,signal}={}){
    if(!catalogUuid(scheduleId)||!Number.isSafeInteger(limit)||limit<1||limit>200||cursor!==undefined&&snapshotAt===undefined||cursor!==undefined&&!catalogUuid(cursor)||
      priorPage!==undefined&&cursor===undefined||
      snapshotAt!==undefined&&(typeof snapshotAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(snapshotAt)||
       !Number.isFinite(Date.parse(snapshotAt))||new Date(snapshotAt).toISOString()!==snapshotAt))
      throw new WorkspaceError(400,'The retention impact page could not be requested.');
    const context=await this.session({signal}),query=new URLSearchParams({scheduleId,limit:String(limit)});
    if(cursor!==undefined)query.set('cursor',cursor);
    if(snapshotAt!==undefined)query.set('snapshotAt',snapshotAt);
    const page=validateTenantExportRetentionPreview(await this.request('/v1/tenant/export-audit/retention/preview?'+query.toString(),{signal}),context,limit,cursor);
    if(page.schedule.scheduleId!==scheduleId)throw new WorkspaceError(503,'The retention impact schedule changed between pages. Restart the review.');
    if(snapshotAt!==undefined&&page?.snapshotAt!==snapshotAt)throw new WorkspaceError(503,'The retention impact snapshot changed. Restart the review.');
    if(priorPage){
      const sameScope=priorPage.scope?.tenantId?.toLowerCase()===page.scope.tenantId.toLowerCase()&&
        priorPage.scope?.entityId?.toLowerCase()===page.scope.entityId.toLowerCase()&&
        JSON.stringify([...(priorPage.scope?.branchIds??[])].map(value=>value.toLowerCase()).sort())===JSON.stringify([...page.scope.branchIds].map(value=>value.toLowerCase()).sort());
      const sameSchedule=['scheduleId','scheduleVersion','retentionDays','effectiveAt','policyReference'].every(key=>priorPage.schedule?.[key]===page.schedule[key]);
      if(!sameScope||!sameSchedule||['asOf','snapshotAt','totalCount','heldConflictCount'].some(key=>priorPage[key]!==page[key]))
        throw new WorkspaceError(503,'Retention impact pages do not share the same review snapshot. Restart the review.');
      const combinedCount=priorPage.items.length+page.items.length;
      if(combinedCount>page.totalCount||page.nextCursor===null&&combinedCount!==page.totalCount||page.nextCursor!==null&&combinedCount>=page.totalCount)
        throw new WorkspaceError(503,'Retention impact pages do not account for the complete result. Restart the review.');
    }
    return page;
  }
  async tenantExportAuditRetentionCommand(command,{signal}={}){
    if(!command||typeof command!=='object'||Array.isArray(command)||!['propose','approve','reject'].includes(command.action)||
      typeof command.reason!=='string'||command.reason.trim().length<10||command.reason.trim().length>1000)
      throw new WorkspaceError(400,'A retention-schedule action and reason are required.');
    if(command.action==='propose'&&Object.keys(command).length===6&&
      Number.isSafeInteger(command.retentionDays)&&command.retentionDays>=1&&command.retentionDays<=36500&&
      typeof command.effectiveAt==='string'&&Number.isFinite(Date.parse(command.effectiveAt))&&new Date(command.effectiveAt).toISOString()===command.effectiveAt&&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(command.effectiveAt)&&
      typeof command.policyReference==='string'&&command.policyReference.trim().length>0&&command.policyReference.length<=200&&
      (command.supersedesScheduleId===null||catalogUuid(command.supersedesScheduleId))){
    }else if(['approve','reject'].includes(command.action)&&Object.keys(command).length===4&&catalogUuid(command.scheduleId)&&command.expectedRevision===1){
    }else throw new WorkspaceError(400,'The retention schedule reference could not be verified.');
    const result=await this.mutate('/v1/tenant/export-audit/retention',{payload:command,signal}),event=result?.event;
    if(result?.format!=='roofus-tenant-export-retention-command-v1'||!event||!catalogUuid(event.eventId)||!catalogUuid(event.scheduleId)||
      !catalogUuid(event.actorId)||!catalogUuid(event.requestId)||!Number.isSafeInteger(event.scheduleVersion)||event.scheduleVersion<1||
      ![1,2].includes(event.revision)||!['schedule_proposed','schedule_approved','schedule_rejected'].includes(event.action)||
      typeof event.eventSha256!=='string'||!/^[a-f0-9]{64}$/.test(event.eventSha256)||
      !['awaiting_review','approved','rejected'].includes(result.state))
      throw new WorkspaceError(503,'The retention-schedule decision could not be verified.');
    return result;
  }
  async tenantExportAuditHold(command,{signal}={}){
    if(!command||typeof command!=='object'||Array.isArray(command)||!['request','approve','reject','request_release','release'].includes(command.action)||
      typeof command.reason!=='string'||command.reason.trim().length<10||command.reason.trim().length>1000)
      throw new WorkspaceError(400,'A legal-hold action and reason are required.');
    const isRequest=command.action==='request';
    if(isRequest?Object.keys(command).length!==3||!catalogUuid(command.exportId):
      Object.keys(command).length!==4||!catalogUuid(command.holdId)||!Number.isSafeInteger(command.expectedRevision)||command.expectedRevision<1)
      throw new WorkspaceError(400,'The legal-hold reference could not be verified.');
    const result=await this.mutate('/v1/tenant/export-audit/holds',{payload:command,signal});
    const event=result?.event;
    if(result?.format!=='roofus-tenant-export-audit-hold-command-v1'||!event||!catalogUuid(event.eventId)||!catalogUuid(event.holdId)||
      !catalogUuid(event.exportId)||!catalogUuid(event.actorId)||!catalogUuid(event.requestId)||typeof event.eventSha256!=='string'||
      !/^[a-f0-9]{64}$/.test(event.eventSha256)||!Number.isSafeInteger(event.revision)||event.revision<1)
      throw new WorkspaceError(503,'The legal-hold decision could not be verified.');
    return result;
  }
  async beginReceiptOverlapReview(expectedScope,kindName){
    const type=kind(kindName),epoch=this.#epoch,expected=catalogScope(expectedScope),check=ctx=>{
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      if(catalogScope(ctx)!==expected||!ctx.branchIds.length||!ctx.grants.includes(type+':read')||!ctx.grants.includes(type+':create'))throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
    };
    check(await this.session());const token=this.#csrf;
    return {
      send:async sourceIds=>{
        const seen=new Set();
        if(!Array.isArray(sourceIds)||!sourceIds.length||sourceIds.length>REVIEW_BATCH_ROWS||sourceIds.some(value=>{
          if(typeof value!=='string'||!value.trim()||value.length>512||value.includes('\0')||!value.isWellFormed()||seen.has(value))return true;
          seen.add(value);return false;
        }))throw new WorkspaceError(400,'The original IDs could not be verified.');
        if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
        const body=JSON.stringify({kind:type,sourceIds});
        if(new TextEncoder().encode(body).length>REVIEW_REQUEST_BYTES)throw new WorkspaceError(400,'The original IDs exceed the review request size.');
        const result=await this.request('/v1/bulk/review-receipt-overlaps',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':token},body});
        check(result?.scope);
        if(result?.kind!==type||!Array.isArray(result.results)||result.results.length!==sourceIds.length||result.results.some((item,index)=>!item||item.sourceId!==sourceIds[index]||!['possible_match','no_visible_match'].includes(item.status)))throw new WorkspaceError(503,'The receipt review could not be verified.');
        return result.results;
      },
      finish:async()=>{check(await this.session());}
    };
  }
  async beginBulkRelationshipReview(expectedScope,kindName){
    const type=kind(kindName),epoch=this.#epoch,expected=catalogScope(expectedScope);
    if(!['properties','jobs'].includes(type))throw new WorkspaceError(400,'This record type has no relationship check.');
    const check=ctx=>{
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      if(catalogScope(ctx)!==expected||!ctx.branchIds.length||!ctx.grants.includes(type+':read')||!ctx.grants.includes(type+':create')||!ctx.grants.includes('customers:read')||type==='jobs'&&!ctx.grants.includes('properties:read'))throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
    };
    check(await this.session());const token=this.#csrf,keys=type==='properties'?['customerId']:['branchId','customerId','propertyId'];
    return {
      send:async rows=>{
        if(!Array.isArray(rows)||!rows.length||rows.length>500||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==keys.length||keys.some(key=>!Object.hasOwn(row,key)||!catalogUuid(row[key]))))throw new WorkspaceError(400,'The relationship references could not be verified.');
        check(expectedScope);
        const result=await this.request('/v1/bulk/review-relationships',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':token},body:JSON.stringify({kind:type,rows})});
        check(result?.scope);
        if(result?.kind!==type||!Array.isArray(result.results)||result.results.length!==rows.length||result.results.some((item,index)=>!item||Object.keys(item).length!==2||item.index!==index||!['ready','unavailable'].includes(item.status)))throw new WorkspaceError(503,'The relationship review could not be verified.');
        return result.results;
      },
      finish:async()=>{check(await this.session());}
    };
  }
  async beginBulkImport(expectedScope,{mapped=false}={}){
    const epoch=this.#epoch,expected=catalogScope(expectedScope),current=await this.session();
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    if(catalogScope(current)!==expected)throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
    const token=this.#csrf;
    return async(kindName,fileSha256,chunkIndex,rows)=>{
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      const type=kind(kindName);
      if(typeof fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(fileSha256)||!Number.isSafeInteger(chunkIndex)||chunkIndex<0||!Array.isArray(rows)||!rows.length||rows.length>100)throw new WorkspaceError(400,'The import batch could not be verified.');
      const result=await this.request(mapped?'/v1/bulk/import-mapped':'/v1/bulk/import',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':token},body:JSON.stringify({kind:type,fileSha256,chunkIndex,rows})});
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      if(result?.kind!==type||result?.chunkIndex!==chunkIndex||result?.accepted!==rows.length||typeof result?.replayed!=='boolean')throw new WorkspaceError(503,'The import result could not be verified. Retry the same file.');
      if(mapped){
        const seen=new Set();
        if(!Array.isArray(result.mappings)||result.mappings.length!==rows.length||result.mappings.some((item,index)=>{
          if(!item||item.sourceId!==rows[index]?.sourceId||!catalogUuid(item.destinationId)||seen.has(item.destinationId.toLowerCase()))return true;
          seen.add(item.destinationId.toLowerCase());return false;
        }))throw new WorkspaceError(503,'The import crosswalk could not be verified. Retry the same file.');
      }
      return result;
    };
  }
  async beginReviewedPropertyImport(expectedScope){
    const epoch=this.#epoch,expected=catalogScope(expectedScope),current=await this.session();
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    if(catalogScope(current)!==expected)throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
    const token=this.#csrf;
    return async(fileSha256,rows)=>{
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      const seen=new Set();
      if(typeof fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(fileSha256)||!Array.isArray(rows)||!rows.length||rows.length>100||rows.some(row=>{
        if(!row||typeof row.sourceId!=='string'||!row.sourceId.trim()||row.sourceId.length>512||row.sourceId.includes('\0')||!row.sourceId.isWellFormed()||seen.has(row.sourceId)||!row.record||typeof row.record!=='object'||Array.isArray(row.record))return true;
        seen.add(row.sourceId);return false;
      }))throw new WorkspaceError(400,'The reviewed property import could not be verified.');
      const body=JSON.stringify({fileSha256,rows});
      if(new TextEncoder().encode(body).length>200*1024)throw new WorkspaceError(400,'The reviewed import is too large for one batch.');
      const result=await this.request('/v1/bulk/import-reviewed-properties',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':token},body});
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      const targets=new Set();
      if(result?.kind!=='properties'||result?.accepted!==rows.length||typeof result?.replayed!=='boolean'||!Array.isArray(result.mappings)||result.mappings.length!==rows.length||result.mappings.some((item,index)=>{
        if(!item||item.sourceId!==rows[index].sourceId||!catalogUuid(item.destinationId)||targets.has(item.destinationId.toLowerCase()))return true;
        targets.add(item.destinationId.toLowerCase());return false;
      }))throw new WorkspaceError(503,'The import crosswalk could not be verified. Retry the same file and choices.');
      return result;
    };
  }
  async beginReviewedJobImport(expectedScope){
    const epoch=this.#epoch,expected=catalogScope(expectedScope),current=await this.session();
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    if(catalogScope(current)!==expected)throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
    const token=this.#csrf;
    return async(fileSha256,rows)=>{
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      const seen=new Set();
      if(typeof fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(fileSha256)||!Array.isArray(rows)||!rows.length||rows.length>100||rows.some(row=>{
        if(!row||typeof row.sourceId!=='string'||!row.sourceId.trim()||row.sourceId.length>512||row.sourceId.includes('\0')||!row.sourceId.isWellFormed()||seen.has(row.sourceId)||!row.record||typeof row.record!=='object'||Array.isArray(row.record))return true;
        seen.add(row.sourceId);return false;
      }))throw new WorkspaceError(400,'The reviewed job import could not be verified.');
      const body=JSON.stringify({fileSha256,rows});
      if(new TextEncoder().encode(body).length>200*1024)throw new WorkspaceError(400,'The reviewed import is too large for one batch.');
      const result=await this.request('/v1/bulk/import-reviewed-jobs',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':token},body});
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      const targets=new Set();
      if(result?.kind!=='jobs'||result?.accepted!==rows.length||typeof result?.replayed!=='boolean'||!Array.isArray(result.mappings)||result.mappings.length!==rows.length||result.mappings.some((item,index)=>{
        if(!item||item.sourceId!==rows[index].sourceId||!catalogUuid(item.destinationId)||targets.has(item.destinationId.toLowerCase()))return true;
        targets.add(item.destinationId.toLowerCase());return false;
      }))throw new WorkspaceError(503,'The import crosswalk could not be verified. Retry the same file and choices.');
      return result;
    };
  }
  async beginPlannedPropertyImport(expectedScope){
    const epoch=this.#epoch,expected=catalogScope(expectedScope),current=await this.session();
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    if(catalogScope(current)!==expected)throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
    const token=this.#csrf;
    return async(fileSha256,manifest,chunkIndex,rows)=>{
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      const seen=new Set();
      if(typeof fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(fileSha256)||!Array.isArray(manifest)||!manifest.length||manifest.length>256||manifest.some(x=>!x||Object.keys(x).sort().join(',')!=='count,digest'||!Number.isSafeInteger(x.count)||x.count<1||x.count>100||typeof x.digest!=='string'||!/^[a-f0-9]{64}$/.test(x.digest))||manifest.reduce((n,x)=>n+x.count,0)>10000||!Number.isSafeInteger(chunkIndex)||chunkIndex<0||chunkIndex>=manifest.length||!Array.isArray(rows)||rows.length!==manifest[chunkIndex].count||rows.some(row=>{
        if(!row||typeof row.sourceId!=='string'||!row.sourceId.trim()||row.sourceId.length>512||row.sourceId.includes('\0')||!row.sourceId.isWellFormed()||seen.has(row.sourceId)||!row.record||typeof row.record!=='object'||Array.isArray(row.record))return true;
        seen.add(row.sourceId);return false;
      }))throw new WorkspaceError(400,'The planned property batch could not be verified.');
      const body=JSON.stringify({fileSha256,manifest,chunkIndex,rows});
      if(new TextEncoder().encode(body).length>200*1024)throw new WorkspaceError(400,'The planned batch is too large.');
      const result=await this.request('/v1/bulk/import-planned-properties',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':token},body});
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      const targets=new Set();
      if(result?.kind!=='properties'||result?.chunkIndex!==chunkIndex||result?.accepted!==rows.length||typeof result?.replayed!=='boolean'||!Array.isArray(result.mappings)||result.mappings.length!==rows.length||result.mappings.some((item,index)=>{
        if(!item||item.sourceId!==rows[index].sourceId||!catalogUuid(item.destinationId)||targets.has(item.destinationId.toLowerCase()))return true;
        targets.add(item.destinationId.toLowerCase());return false;
      }))throw new WorkspaceError(503,'The import crosswalk could not be verified. Retry the same file and choices.');
      return result;
    };
  }
  async beginPlannedJobImport(expectedScope){
    const epoch=this.#epoch,expected=catalogScope(expectedScope),current=await this.session();
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    if(catalogScope(current)!==expected)throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
    const token=this.#csrf;
    return async(fileSha256,manifest,chunkIndex,rows)=>{
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      const seen=new Set();
      if(typeof fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(fileSha256)||!Array.isArray(manifest)||!manifest.length||manifest.length>256||manifest.some(x=>!x||Object.keys(x).sort().join(',')!=='count,digest'||!Number.isSafeInteger(x.count)||x.count<1||x.count>100||typeof x.digest!=='string'||!/^[a-f0-9]{64}$/.test(x.digest))||manifest.reduce((n,x)=>n+x.count,0)>10000||!Number.isSafeInteger(chunkIndex)||chunkIndex<0||chunkIndex>=manifest.length||!Array.isArray(rows)||rows.length!==manifest[chunkIndex].count||rows.some(row=>{
        if(!row||typeof row.sourceId!=='string'||!row.sourceId.trim()||row.sourceId.length>512||row.sourceId.includes('\0')||!row.sourceId.isWellFormed()||seen.has(row.sourceId)||!row.record||typeof row.record!=='object'||Array.isArray(row.record))return true;
        seen.add(row.sourceId);return false;
      }))throw new WorkspaceError(400,'The planned job batch could not be verified.');
      const body=JSON.stringify({fileSha256,manifest,chunkIndex,rows});
      if(new TextEncoder().encode(body).length>200*1024)throw new WorkspaceError(400,'The planned batch is too large.');
      const result=await this.request('/v1/bulk/import-planned-jobs',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':token},body});
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      const targets=new Set();
      if(result?.kind!=='jobs'||result?.chunkIndex!==chunkIndex||result?.accepted!==rows.length||typeof result?.replayed!=='boolean'||!Array.isArray(result.mappings)||result.mappings.length!==rows.length||result.mappings.some((item,index)=>{
        if(!item||item.sourceId!==rows[index].sourceId||!catalogUuid(item.destinationId)||targets.has(item.destinationId.toLowerCase()))return true;
        targets.add(item.destinationId.toLowerCase());return false;
      }))throw new WorkspaceError(503,'The import crosswalk could not be verified. Retry the same file and choices.');
      return result;
    };
  }
  scope(){return this.request('/v1/operating-records/scope');}
  workspaceSearch(query,recordKind,cursor=null){
    if(typeof query!=='string'||query.trim().length<2||query.trim().length>100||!['jobs','customers',...Object.keys(businessSearchKinds)].includes(recordKind))throw new WorkspaceError(400,'Enter a search of 2 to 100 characters.');
    const payload={query:query.trim(),kind:recordKind,limit:25,...(cursor?{cursor:id(cursor)}:{})};
    return this.mutate('/v1/workspace-search',{payload});
  }
  workspaceSearchRecord(recordKind,recordId){
    if(!['jobs','customers',...Object.keys(businessSearchKinds)].includes(recordKind))throw new WorkspaceError(400,'Invalid record type.');
    return this.request('/v1/workspace-search/'+recordKind+'/'+id(recordId));
  }
  async claims(jobId){
    const records=[],job=id(jobId);let afterId;
    for(let page=0;page<100;page++){
      const q=new URLSearchParams({jobId:job,limit:'100',...(afterId?{afterId}:{})});
      const result=await this.request('/v1/claims?'+q);
      if(!Array.isArray(result?.records))throw new WorkspaceError(503,'The claim list could not be verified.');
      records.push(...result.records);if(!result.nextCursor)return records;
      if(result.nextCursor===afterId)break;afterId=id(result.nextCursor);
    }
    throw new WorkspaceError(503,'Claim history is too large to load.');
  }
  claim(claimId){return this.request('/v1/claims/'+id(claimId));}
  async exportClaimObservations(expectedScope,claim,signal){
    if(!catalogUuid(claim?.id)||!catalogUuid(claim?.branchId))throw new WorkspaceError(400,'Choose a claim to export.');
    const epoch=this.#epoch, expected=collectionScope(expectedScope);
    const denied=()=>new WorkspaceError(403,'Your collection export access changed. Refresh and try again.');
    const invalid=()=>new WorkspaceError(503,'The export could not be verified. Please retry.');
    const check=current=>{
      signal?.throwIfAborted();
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      if(collectionScope(current)!==expected||this.#latestCollectionScope!==expected||
        !current.branchIds.some(branch=>branch.toLowerCase()===claim.branchId.toLowerCase())||
        !['jobs:read','claims:read','claim-collections:read','claim-collections:export'].every(g=>current.grants.includes(g)))throw denied();
    };
    check(await this.session({signal}));
    const token=this.#csrf;
    if(!token)throw denied();
    const response=await this.request('/v1/claims/'+claim.id+'/collection-observation-export',{
      method:'POST',body:'{}',headers:{'content-type':'application/json','x-csrf-token':token},
      rawResponse:true,signal,timeoutMs:180000
    });
    const digest=response?.headers.get('x-content-sha256'),exportId=response?.headers.get('x-export-id');
    const count=response?.headers.get('x-export-record-count');
    if(response?.status!==200||response.headers.get('content-type')?.split(';')[0].trim()!=='application/x-ndjson'||
      !catalogUuid(exportId)||!digest||!/^[a-f0-9]{64}$/.test(digest)||count===null||!/^(0|[1-9]\d*)$/.test(count)||!Number.isSafeInteger(Number(count)))throw invalid();
    const blob=await response.blob();
    if(!blob.size||blob.size>32*1024*1024)throw invalid();
    const bytes=await blob.arrayBuffer();
    signal?.throwIfAborted();
    const first=new Uint8Array(bytes,0,Math.min(4096,bytes.byteLength)),newline=first.indexOf(10);
    if(newline<0)throw invalid();
    let metadata;
    try{metadata=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(first.subarray(0,newline)));}catch{throw invalid();}
    if(metadata?.type!=='metadata'||metadata.format!=='roofus-claim-collection-observations-v1'||
      !catalogUuid(metadata.claimId)||metadata.claimId.toLowerCase()!==claim.id.toLowerCase()||
      metadata.description!=='staff_reported_unverified'||metadata.financialEffect!=='none')throw invalid();
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    if(Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')!==digest)throw invalid();
    check(await this.session({signal}));
    if(this.#csrf!==token)throw denied();
    return {blob,exportId,count:Number(count)};
  }
  collectionObservationsPage(claimId,afterId=null){
    const q=new URLSearchParams({claimId:id(claimId),limit:'100',...(afterId?{afterId:id(afterId)}:{})});
    return this.request('/v1/claim-collection-observations?'+q);
  }
  collectionObservation(recordId){return this.request('/v1/claim-collection-observations/'+id(recordId));}
  collectionObservationVersionsPage(recordId,afterVersion=0){
    if(!Number.isSafeInteger(afterVersion)||afterVersion<0)throw new WorkspaceError(400,'Invalid history position');
    return this.request('/v1/claim-collection-observations/'+id(recordId)+'/versions?'+new URLSearchParams({limit:'100',afterVersion:String(afterVersion)}));
  }
  async beginCollectionObservationSave(expectedScope,branchId){
    const epoch=this.#epoch,expected=collectionScope(expectedScope);
    if(!catalogUuid(branchId))throw new WorkspaceError(400,'A valid observation branch is required.');
    const check=ctx=>{
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      if(collectionScope(ctx)!==expected||!ctx.branchIds.some(x=>x.toLowerCase()===branchId.toLowerCase())||!['jobs:read','claims:read','claims:write','claim-collections:read','claim-collections:write'].every(g=>ctx.grants.includes(g)))throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
    };
    const current=await this.session();check(current);const token=this.#csrf;
    if(typeof token!=='string'||!token)throw new WorkspaceError(503,'The workspace session could not be verified.');
    const context={...current,branchIds:[...current.branchIds],grants:[...current.grants]};
    return {context,send:async(payload,key,record)=>{
      if(typeof key!=='string'||!key.trim())throw new WorkspaceError(400,'A stable observation command key is required.');
      if(record&&(!Number.isSafeInteger(record.revision)||record.revision<1))throw new WorkspaceError(400,'A current observation revision is required.');
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      if(this.#latestCollectionScope!==expected||this.#csrf!==token)throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
      const result=await this.request('/v1/claim-collection-observations'+(record?'/'+id(record.id):''),{method:record?'PATCH':'POST',headers:{'content-type':'application/json','x-csrf-token':token,'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})},body:JSON.stringify(payload)});
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      if(this.#latestCollectionScope!==expected||this.#csrf!==token)throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
      return result;
    }};
  }
  supplementQueue(cursor=null){
    const q=new URLSearchParams({limit:'25',...(cursor?{cursor:id(cursor)}:{})});
    return this.request('/v1/supplements/queue?'+q);
  }
  evidenceQueue({cursor=null,status='',through='',mine=false}={}){
    const q=new URLSearchParams({limit:'25'});if(mine)q.set('mine','1');
    if(status){if(!['needed','gathering','obtained','not_needed'].includes(status))throw new WorkspaceError(400,'Invalid evidence status');q.set('status',status);}
    if(through){if(!/^\d{4}-\d{2}-\d{2}$/.test(through)||!Number.isFinite(Date.parse(through+'T00:00:00Z'))||new Date(through+'T00:00:00Z').toISOString().slice(0,10)!==through)throw new WorkspaceError(400,'Invalid follow-up date');q.set('through',through);}
    if(cursor)q.set('cursor',id(cursor));
    return this.request('/v1/supplement-evidence/queue?'+q);
  }
  async supplements(claimId){
    const items=[],claim=id(claimId);let afterId;
    for(let page=0;page<100;page++){
      const result=await this.request('/v1/supplements?'+new URLSearchParams({claimId:claim,limit:'100',...(afterId?{afterId}:{})}));
      if(!Array.isArray(result?.items))throw new WorkspaceError(503,'The supplement list could not be verified.');
      items.push(...result.items);if(!result.nextCursor)return items;
      if(result.nextCursor===afterId)break;afterId=id(result.nextCursor);
    }
    throw new WorkspaceError(503,'Supplement history is too large to load.');
  }
  supplement(supplementId){return this.request('/v1/supplements/'+id(supplementId));}
  async supplementEvidence(supplementId){
    const items=[],supplement=id(supplementId);let afterId;
    for(let page=0;page<100;page++){
      const result=await this.request('/v1/supplement-evidence?'+new URLSearchParams({supplementId:supplement,limit:'100',...(afterId?{afterId}:{})}));
      if(!Array.isArray(result?.items))throw new WorkspaceError(503,'The evidence list could not be verified.');
      items.push(...result.items);if(result.nextCursor===null)return items;
      const next=id(result.nextCursor);if(afterId&&next<=afterId)break;afterId=next;
    }
    throw new WorkspaceError(503,'Evidence history is too large to load.');
  }
  supplementEvidenceItem(recordId){return this.request('/v1/supplement-evidence/'+id(recordId));}
  async supplementEvidenceVersions(recordId){
    const versions=[],record=id(recordId);let afterVersion=0;
    for(let page=0;page<100;page++){
      const result=await this.request('/v1/supplement-evidence/'+record+'/versions?'+new URLSearchParams({limit:'100',afterVersion:String(afterVersion)}));
      if(!Array.isArray(result?.versions))throw new WorkspaceError(503,'The evidence history could not be verified.');
      versions.push(...result.versions);if(result.nextVersion===null)return versions;
      if(!Number.isSafeInteger(result.nextVersion)||result.nextVersion<=afterVersion)break;afterVersion=result.nextVersion;
    }
    throw new WorkspaceError(503,'Evidence history is too large to load.');
  }
  saveSupplementEvidence(payload,key,record){
    if(typeof key!=='string'||!key.trim())throw new WorkspaceError(400,'A stable evidence command key is required.');
    if(record&&(!Number.isSafeInteger(record.revision)||record.revision<1))throw new WorkspaceError(400,'A current evidence revision is required.');
    return this.mutate('/v1/supplement-evidence'+(record?'/'+id(record.id):''),{method:record?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});
  }
  async supplementVersions(supplementId){
    const versions=[],record=id(supplementId);let afterVersion=0;
    for(let page=0;page<100;page++){
      const result=await this.request('/v1/supplements/'+record+'/versions?'+new URLSearchParams({limit:'100',afterVersion:String(afterVersion)}));
      if(!Array.isArray(result?.versions))throw new WorkspaceError(503,'The supplement history could not be verified.');
      versions.push(...result.versions);if(!result.nextVersion)return versions;
      if(!Number.isSafeInteger(result.nextVersion)||result.nextVersion<=afterVersion)break;afterVersion=result.nextVersion;
    }
    throw new WorkspaceError(503,'Supplement history is too large to load.');
  }
  saveSupplement(payload,key,record){
    if(typeof key!=='string'||!key.trim())throw new WorkspaceError(400,'A stable supplement command key is required.');
    if(record&&(!Number.isSafeInteger(record.revision)||record.revision<1))throw new WorkspaceError(400,'A current supplement revision is required.');
    return this.mutate('/v1/supplements'+(record?'/'+id(record.id):''),{method:record?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});
  }
  async claimVersions(claimId){
    const records=[],record=id(claimId);let afterVersion=0;
    for(let page=0;page<100;page++){
      const q=new URLSearchParams({limit:'100',afterVersion:String(afterVersion)}),result=await this.request('/v1/claims/'+record+'/versions?'+q);
      if(!Array.isArray(result?.records))throw new WorkspaceError(503,'The claim history could not be verified.');
      records.push(...result.records);if(!result.nextVersion)return records;
      if(!Number.isSafeInteger(result.nextVersion)||result.nextVersion<=afterVersion)break;afterVersion=result.nextVersion;
    }
    throw new WorkspaceError(503,'Claim history is too large to load.');
  }
  saveClaim(payload,key,record){
    if(typeof key!=='string'||!key.trim())throw new WorkspaceError(400,'A stable claim command key is required.');
    if(record&&(!Number.isSafeInteger(record.revision)||record.revision<1))throw new WorkspaceError(400,'A current claim revision is required.');
    return this.mutate('/v1/claims'+(record?'/'+id(record.id):''),{method:record?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});
  }
  fieldRecords(){return this.all('/v1/field');}
  costRecords(){return this.all('/v1/job-costs');}
  costRecord(recordId){return this.request('/v1/job-costs/'+id(recordId));}
  costSources(jobId){return this.request('/v1/job-costs/sources?jobId='+id(jobId));}
  costChecks(recordId){return this.request('/v1/job-costs/'+id(recordId)+'/checks');}
  async costVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/job-costs/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Completion history is too large to load.');}
  costCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid cost action');return this.mutate('/v1/job-costs'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  supplierStatementRead(suffix=''){return this.request('/v1/supplier-statements'+suffix);}
  bankReviewRead(suffix=''){return this.request('/v1/bank-reviews'+suffix);}
  bankAdjustmentRead(suffix=''){return this.request('/v1/bank-adjustments'+suffix);}
  bankAdjustmentShadowRead(suffix=''){return this.request('/v1/bank-adjustment-shadow'+suffix);}
  bankAdjustmentShadowCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void','post'].includes(action))throw new WorkspaceError(400,'Invalid bank adjustment ledger action');return this.mutate('/v1/bank-adjustment-shadow'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  bankAdjustmentCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void'].includes(action))throw new WorkspaceError(400,'Invalid bank adjustment action');return this.mutate('/v1/bank-adjustments'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  bankReviewCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void'].includes(action))throw new WorkspaceError(400,'Invalid bank review action');return this.mutate('/v1/bank-reviews'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  bankPreparationRead(suffix=''){return this.request('/v1/bank-preparation'+suffix);}
  bankPreparationCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void'].includes(action))throw new WorkspaceError(400,'Invalid bank preparation action');return this.mutate('/v1/bank-preparation'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  supplierStatementCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void'].includes(action))throw new WorkspaceError(400,'Invalid supplier statement action');return this.mutate('/v1/supplier-statements'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  statementRead(suffix=''){return this.request('/v1/statements'+suffix);}
  statementCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void'].includes(action))throw new WorkspaceError(400,'Invalid statement action');return this.mutate('/v1/statements'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  openingRead(suffix=''){return this.request('/v1/openings'+suffix);}
  openingCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void'].includes(action))throw new WorkspaceError(400,'Invalid opening action');return this.mutate('/v1/openings'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  cashShadowRead(suffix=''){return this.request('/v1/cash-shadow'+suffix);}
  supplierPaymentShadowRead(suffix=''){return this.request('/v1/supplier-payment-shadow'+suffix);}
  supplierPaymentShadowCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void','post'].includes(action))throw new WorkspaceError(400,'Invalid supplier payment posting action');return this.mutate('/v1/supplier-payment-shadow'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  cashShadowCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void','post'].includes(action))throw new WorkspaceError(400,'Invalid cash posting action');return this.mutate('/v1/cash-shadow'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  arShadowRead(suffix=''){return this.request('/v1/ar-shadow'+suffix);}
  arShadowCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void','post'].includes(action))throw new WorkspaceError(400,'Invalid customer AR action');return this.mutate('/v1/ar-shadow'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  shadowRead(suffix=''){return this.request('/v1/shadow-ledger'+suffix);}
  shadowCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void','post'].includes(action))throw new WorkspaceError(400,'Invalid shadow action');return this.mutate('/v1/shadow-ledger'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  cashRecords(){return this.all('/v1/cash-preparation');}
  cashRecord(recordId){return this.request('/v1/cash-preparation/'+id(recordId));}
  cashSources(){return this.request('/v1/cash-preparation/sources');}
  cashReport(){return this.request('/v1/cash-preparation/report');}
  cashChecks(recordId){return this.request('/v1/cash-preparation/'+id(recordId)+'/checks');}
  async cashVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/cash-preparation/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Cash history is too large to load.');}
  cashCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid cash action');return this.mutate('/v1/cash-preparation'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  cashPrepared(recordId){return this.request('/v1/cash-preparation/'+id(recordId)+'/prepared');}
  supplierPaymentRecords(){return this.all('/v1/supplier-payments');}
  supplierPaymentRecord(recordId){return this.request('/v1/supplier-payments/'+id(recordId));}
  supplierPaymentSources(){return this.request('/v1/supplier-payments/sources');}
  supplierPaymentReport(){return this.request('/v1/supplier-payments/report');}
  supplierPaymentChecks(recordId){return this.request('/v1/supplier-payments/'+id(recordId)+'/checks');}
  async supplierPaymentVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/supplier-payments/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Cash history is too large to load.');}
  supplierPaymentCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid supplier payment action');return this.mutate('/v1/supplier-payments'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  supplierPaymentPrepared(recordId){return this.request('/v1/supplier-payments/'+id(recordId)+'/prepared');}
  billingRecords(){return this.all('/v1/customer-billing');}
  billingRecord(recordId){return this.request('/v1/customer-billing/'+id(recordId));}
  billingSources(){return this.request('/v1/customer-billing/sources');}
  billingChecks(recordId){return this.request('/v1/customer-billing/'+id(recordId)+'/checks');}
  async billingVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/customer-billing/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Completion history is too large to load.');}
  billingCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid billing action');return this.mutate('/v1/customer-billing'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  billingPrepared(recordId){return this.request('/v1/customer-billing/'+id(recordId)+'/prepared');}
  payableRecords(){return this.all('/v1/payables');}
  payableRecord(recordId){return this.request('/v1/payables/'+id(recordId));}
  payableSources(){return this.request('/v1/payables/sources');}
  payableChecks(recordId){return this.request('/v1/payables/'+id(recordId)+'/checks');}
  async payableVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/payables/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Completion history is too large to load.');}
  payableCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid payable action');return this.mutate('/v1/payables'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  payablePrepared(recordId){return this.request('/v1/payables/'+id(recordId)+'/prepared');}
  financeRecords(){return this.all('/v1/finance-foundation');}
  financeRecord(recordId){return this.request('/v1/finance-foundation/'+id(recordId));}
  financeSources(){return this.request('/v1/finance-foundation/sources');}
  financeChecks(recordId){return this.request('/v1/finance-foundation/'+id(recordId)+'/checks');}
  async financeVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/finance-foundation/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Completion history is too large to load.');}
  financeCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid finance action');return this.mutate('/v1/finance-foundation'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  financePrepared(recordId){return this.request('/v1/finance-foundation/'+id(recordId)+'/prepared');}
  handoffRecords(){return this.all('/v1/accounting-handoff');}
  handoffRecord(recordId){return this.request('/v1/accounting-handoff/'+id(recordId));}
  handoffSources(jobId){return this.request('/v1/accounting-handoff/sources?jobId='+id(jobId));}
  handoffChecks(recordId){return this.request('/v1/accounting-handoff/'+id(recordId)+'/checks');}
  async handoffVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/accounting-handoff/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Completion history is too large to load.');}
  handoffCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid handoff action');return this.mutate('/v1/accounting-handoff'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  handoffPrepared(recordId){return this.request('/v1/accounting-handoff/'+id(recordId)+'/prepared');}
  completionRecords(){return this.all('/v1/completion');}
  completionRecord(recordId){return this.request('/v1/completion/'+id(recordId));}
  completionSources(jobId){return this.request('/v1/completion/sources?jobId='+id(jobId));}
  completionChecks(recordId){return this.request('/v1/completion/'+id(recordId)+'/checks');}
  async completionVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/completion/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Completion history is too large to load.');}
  completionCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid completion action');return this.mutate('/v1/completion'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  fieldSources(){return this.all('/v1/field/sources');}
  fieldRecord(recordId){return this.request('/v1/field/'+id(recordId));}
  async fieldVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/field/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Daily field history is too large to load.');}
  fieldCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid daily field action');return this.mutate('/v1/field'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  productionRecords(){return this.all('/v1/production');}
  productionRecord(recordId){return this.request('/v1/production/'+id(recordId));}
  productionReadiness(recordId){return this.request('/v1/production/'+id(recordId)+'/readiness');}
  async productionVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/production/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Production history is too large to load.');}
  productionCommand(action,payload,key,record){if(!['create','update','submit','approve','reject','revise','discard'].includes(action))throw new WorkspaceError(400,'Invalid production action');return this.mutate('/v1/production'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  deliveryCases(){return this.all('/v1/delivery-resolution');}
  deliveryCaseSources(){return this.all('/v1/delivery-resolution/sources');}
  deliveryCase(recordId){return this.request('/v1/delivery-resolution/'+id(recordId));}
  async deliveryCaseVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/delivery-resolution/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Delivery case history is too large to load.');}
  deliveryCaseCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','reopen','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid delivery case action');return this.mutate('/v1/delivery-resolution'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  materialReceipts(){return this.all('/v1/material-receipts');}
  materialReceiptSources(){return this.all('/v1/material-receipts/sources');}
  materialReceipt(recordId){return this.request('/v1/material-receipts/'+id(recordId));}
  async materialReceiptVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/material-receipts/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Material receipt history is too large to load.');}
  materialReceiptCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid material receipt action');return this.mutate('/v1/material-receipts'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':`"${record.revision}"`}:{})}});}
  purchasingPath(kind){if(!['vendor','order'].includes(kind))throw new WorkspaceError(400,'Invalid purchasing record type');return '/v1/purchasing/'+(kind==='vendor'?'vendors':'orders');}
  purchasingList(kind){return this.all(this.purchasingPath(kind));}
  deliveryPromises(issueId){return this.request('/v1/purchasing/issuances/'+id(issueId)+'/delivery-windows');}
  recordDeliveryPromise(issueId,payload,key){return this.mutate('/v1/purchasing/issuances/'+id(issueId)+'/delivery-windows',{payload,headers:{'idempotency-key':key}});}
  purchaseIssuanceSettings(){return this.request('/v1/purchasing/issuance-settings');}
  purchaseIssuances(recordId){return this.all('/v1/purchasing/orders/'+id(recordId)+'/issuances');}
  async purchaseIssueEvents(issueId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/purchasing/issuances/'+id(issueId)+'/events?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Issuance history is too large to load.');}
  purchaseIssueCommand(action,payload,key,record){if(!['authorize','enqueue','cancel','reconcile'].includes(action))throw new WorkspaceError(400,'Invalid issuance action');return this.mutate('/v1/purchasing/'+(action==='authorize'?'orders':'issuances')+'/'+id(record.id)+'/'+action,{payload,headers:{'idempotency-key':key,'if-match':`"${record.revision}"`}});}
  purchasingRecord(kind,recordId){return this.request(this.purchasingPath(kind)+'/'+id(recordId));}
  async purchasingVersions(kind,recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request(this.purchasingPath(kind)+'/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Purchasing history is too large to load.');}
  purchasingCommand(kind,action,payload,key,record){if(!(kind==='vendor'?['create','update']:['create','update','submit','prepare','reject','revise']).includes(action))throw new WorkspaceError(400,'Invalid purchasing action');return this.mutate(this.purchasingPath(kind)+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':`"${record.revision}"`}:{})}});}
  estimates(){return this.all('/v1/estimates');}
  estimate(recordId){return this.request(`/v1/estimates/${id(recordId)}`);}
  async estimateVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request(`/v1/estimates/${id(recordId)}/versions?limit=100&afterVersion=${after}`);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Estimate history is too large to load. Contact your administrator.');}
  estimateTakeoffSources(recordId){return this.all('/v1/estimates/'+id(recordId)+'/takeoff-sources');}
  estimatePreview(record,commercial){return this.mutate(`/v1/estimates/${id(record.id)}/preview`,{payload:{commercial},headers:{'if-match':`"${record.revision}"`}});}
  estimateCommand(action,payload,key,record){
    if(!['create','update','submit','approve','reject','revise','rebase','alternative','bind_takeoff','unbind_takeoff'].includes(action))throw new WorkspaceError(400,'Invalid estimate action');
    const suffix=action==='alternative'?'alternatives':action.replaceAll('_','-');
    return this.mutate('/v1/estimates'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+suffix)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':`"${record.revision}"`}:{})}});
  }
  providerQualification(){return this.request('/v1/extraction/qualification');}
  extractionContract(){return this.request('/v1/extraction/contract');}
  extractions(recordId){return this.all('/v1/takeoffs/'+id(recordId)+'/extractions');}
  async extractionEvents(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/extractions/'+id(recordId)+'/events?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Extraction history is too large to load.');}
  extractionCommand(action,payload,key,record){if(!['enqueue','retry','cancel','adopt'].includes(action))throw new WorkspaceError(400,'Invalid extraction command');const path=action==='enqueue'?'/v1/takeoffs/'+id(record.id)+'/extractions':'/v1/extractions/'+id(record.id)+'/'+action;return this.mutate(path,{payload,headers:{'idempotency-key':key,'if-match':'"'+record.revision+'"'}});}
  processingTasks(recordId){return this.all('/v1/takeoffs/'+id(recordId)+'/processing');}
  processingTask(recordId){return this.request('/v1/takeoff-processing/'+id(recordId));}
  async processingEvents(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/takeoff-processing/'+id(recordId)+'/events?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Processing history is too large to load.');}
  processingCommand(action,payload,key,record){if(!['enqueue','retry','cancel'].includes(action))throw new WorkspaceError(400,'Invalid processing action');const path=action==='enqueue'?'/v1/takeoffs/'+id(record.id)+'/processing':'/v1/takeoff-processing/'+id(record.id)+'/'+action;return this.mutate(path,{payload,headers:{'idempotency-key':key,'if-match':'"'+record.revision+'"'}});}
  takeoffs(){return this.all('/v1/takeoffs');}
  takeoff(recordId){return this.request('/v1/takeoffs/'+id(recordId));}
  takeoffHandoff(recordId){return this.request('/v1/takeoffs/'+id(recordId)+'/handoff');}
  async takeoffVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/takeoffs/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Takeoff history is too large to load.');}
  takeoffCommand(action,payload,key,record){if(!['create','revise','process','review'].includes(action))throw new WorkspaceError(400,'Invalid takeoff action');return this.mutate('/v1/takeoffs'+(action==='create'?'':'/'+id(record.id)+'/'+action),{payload,headers:{'idempotency-key':key,...(record?{'if-match':'"'+record.revision+'"'}:{})}});}
  contracts(){return this.all('/v1/contracts');}
  contractSettings(){return this.request('/v1/contracts?limit=1');}
  contract(recordId){return this.request('/v1/contracts/'+id(recordId));}
  jobContractHandoff(recordId){return this.request('/v1/jobs/'+id(recordId)+'/contract-handoff');}
  async contractVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/contracts/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Contract history is too large to load.');}
  contractCommand(action,payload,key,record){if(!['record','accept','convert','void'].includes(action))throw new WorkspaceError(400,'Invalid contract action');return this.mutate('/v1/contracts'+(action==='record'?'':'/'+id(record.id)+'/'+action),{payload,headers:{'idempotency-key':key,...(record?{'if-match':'"'+record.revision+'"'}:{})}});}
  deliveries(){return this.all('/v1/deliveries');}
  deliverySettings(){return this.request('/v1/deliveries?limit=1');}
  delivery(recordId){return this.request('/v1/deliveries/'+id(recordId));}
  async deliveryVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/deliveries/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Delivery history is too large to load.');}
  deliveryCommand(action,payload,key,record){if(!['create','authorize','dispatch','withdraw','expire','link'].includes(action))throw new WorkspaceError(400,'Invalid delivery action');return this.mutate('/v1/deliveries'+(action==='create'?'':'/'+id(record.id)+'/'+(action==='link'?'links':action)),{payload,headers:{'idempotency-key':key,...(record?{'if-match':'"'+record.revision+'"'}:{})}});}
  proposals(){return this.all('/v1/proposals');}
  proposal(recordId){return this.request('/v1/proposals/'+id(recordId));}
  proposalTemplates(){return this.request('/v1/proposals/templates').then(r=>r.records);}
  proposalPreview(recordId){return this.request('/v1/proposals/'+id(recordId)+'/preview');}
  async proposalVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/proposals/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Proposal history is too large to load.');}
  proposalCommand(action,payload,key,record){if(!['create','update','submit','prepare','reject','revise','rebase'].includes(action))throw new WorkspaceError(400,'Invalid proposal action');return this.mutate('/v1/proposals'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':'"'+record.revision+'"'}:{})}});}
  inspections(){return this.all('/v1/inspections');}
  inspection(recordId){return this.request(`/v1/inspections/${id(recordId)}`);}
  inspectionChecklist(){return this.request('/v1/inspections/checklist');}
  inspectionInspectors(){return this.request('/v1/inspections/inspectors').then(r=>r.records);}
  async inspectionHistory(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request(`/v1/inspections/${id(recordId)}/history?limit=100&afterRevision=${after}`);records.push(...r.records);if(!r.nextRevision)return records;after=r.nextRevision;}throw new WorkspaceError(503,'Inspection history is too large to load. Contact your administrator.');}
  inspectionCommand(action,payload,key,record){
    if(!['create','update','complete','reopen','cancel','checklist.configure'].includes(action))throw new WorkspaceError(400,'Invalid inspection action');
    const path=action==='checklist.configure'?'/checklist':action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action);
    return this.mutate('/v1/inspections'+path,{method:['update','checklist.configure'].includes(action)?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':`"${record.revision}"`}:{})}});
  }
  async leadFollowups(asOf,expectedScope,{signal}={}){
    if(!isoDay(asOf))throw new WorkspaceError(400,'A valid local date is required.');
    const authority=catalogScope(expectedScope),result=await this.request('/v1/lead-followups?'+new URLSearchParams({through:asOf,limit:'10'}),{signal});
    if(catalogScope(result?.scope)!==authority)throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
    const counts=result?.counts,rows=result?.records;
    if(result?.asOf!==asOf||!counts||!Number.isSafeInteger(counts.overdue)||counts.overdue<0||!Number.isSafeInteger(counts.dueToday)||counts.dueToday<0||!Number.isSafeInteger(counts.overdue+counts.dueToday)||!Array.isArray(rows)||rows.length>10||typeof result.hasMore!=='boolean')throw new WorkspaceError(503,'The follow-up queue could not be verified.');
    let previousDate='',previousId='',overdue=0,dueToday=0;
    for(const r of rows){
      if(!r||!catalogUuid(r.id)||typeof r.title!=='string'||!r.title.trim()||r.title.length>200||typeof r.nextAction!=='string'||!r.nextAction.trim()||r.nextAction.length>500||!isoDay(r.dueDate)||r.dueDate>asOf||r.dueDate<previousDate||r.dueDate===previousDate&&r.id.toLowerCase()<=previousId)throw new WorkspaceError(503,'The follow-up queue could not be verified.');
      if(r.dueDate===asOf)dueToday++;else overdue++;previousDate=r.dueDate;previousId=r.id.toLowerCase();
    }
    const total=counts.overdue+counts.dueToday;
    if(rows.length!==Math.min(total,10)||overdue!==Math.min(counts.overdue,10)||dueToday!==Math.min(counts.dueToday,Math.max(0,10-counts.overdue))||result.hasMore!==(total>rows.length))throw new WorkspaceError(503,'The follow-up queue could not be verified.');
    return result;
  }
  async leads({signal}={}){
    const epoch=this.#epoch;if(signal?.aborted)throw new WorkspaceError(499,'Lead loading was canceled.');
    const expected=await this.#initialListAuthority(),authority=catalogScope(expected),records=[];let cursor=null,fingerprint=null;
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    if(signal?.aborted)throw new WorkspaceError(499,'Lead loading was canceled.');
    for(;;){
      const page=await this.request('/v1/leads-catalog?limit=500'+(cursor?'&cursor='+encodeURIComponent(cursor):''),{signal});
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      if(signal?.aborted)throw new WorkspaceError(499,'Lead loading was canceled.');
      validateCatalogPage(page,'leads',expected,authority,cursor,500);
      if(fingerprint!==null&&fingerprint!==page.catalogFingerprint)throw new WorkspaceError(409,'Leads changed while loading. Refresh and try again.');
      fingerprint=page.catalogFingerprint;records.push(...page.records);
      if(page.nextCursor===null)break;cursor=page.nextCursor.toLowerCase();
    }
    const final=await this.request('/v1/leads-catalog/check',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':this.#csrf},body:'{}',signal});
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    if(signal?.aborted)throw new WorkspaceError(499,'Lead loading was canceled.');
    if(catalogScope(final?.scope)!==authority)throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
    if(typeof final?.catalogFingerprint!=='string'||!/^[0-9a-f]{64}$/.test(final.catalogFingerprint))throw new WorkspaceError(503,'The lead catalog could not be verified.');
    if(final.catalogFingerprint!==fingerprint)throw new WorkspaceError(409,'Leads changed while loading. Refresh and try again.');
    return records;
  }
  lead(recordId){return this.request(`/v1/crm/leads/${id(recordId)}`);}
  leadStages(){return this.request('/v1/crm/stages').then(r=>r.records);}
  leadOwners(){return this.request('/v1/crm/owners').then(r=>r.records);}
  leadDuplicates(payload){return this.request('/v1/crm/leads/duplicates?'+new URLSearchParams({customerId:payload.customerId,propertyId:payload.propertyId,branchId:payload.branchId})).then(r=>r.records);}
  async leadActivities(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request(`/v1/crm/leads/${id(recordId)}/activities?limit=100&afterRevision=${after}`);records.push(...r.records);if(!r.nextRevision)return records;after=r.nextRevision;}throw new WorkspaceError(503,'History is too large to load. Contact your administrator.');}
  saveLead(payload,key,record){return this.mutate('/v1/crm/leads'+(record?'/'+id(record.id):''),{method:record?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':`"${record.revision}"`}:{})}});}
  correctLeadContact(record,payload,key){return this.mutate(`/v1/crm/leads/${id(record.id)}/contact-corrections`,{payload,headers:{'idempotency-key':key,'if-match':`"${record.revision}"`}});}
  leadCallback(record,action,payload,key){
    if(!['offer','cancel','accept','reschedule'].includes(action))throw new TypeError('Invalid callback action');
    return this.mutate(`/v1/crm/leads/${id(record.id)}/callback-handoff/${action}`,{payload,headers:{'idempotency-key':key,'if-match':`"${record.revision}"`}});
  }
  leadContact(record,payload,key){return this.mutate(`/v1/crm/leads/${id(record.id)}/contacts`,{payload,headers:{'idempotency-key':key,'if-match':`"${record.revision}"`}});}
  leadNote(record,note,key){return this.mutate(`/v1/crm/leads/${id(record.id)}/activities`,{payload:{note},headers:{'idempotency-key':key,'if-match':`"${record.revision}"`}});}
  saveLeadStage(stage,payload,key){return this.mutate('/v1/crm/stages/'+encodeURIComponent(stage.code),{method:'PATCH',payload,headers:{'idempotency-key':key,'if-match':`"${stage.revision}"`}});}
  list(type,options={}){return this.#listCatalog(kind(type),options);}
  async tenantDataExport(type,{expectedScope,onProgress,onComplete,signal}={}){
    type=kind(type);const epoch=this.#epoch,expected=expectedScope??await this.session({signal}),authority=catalogScope(expected),records=[];
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    let cursor=null,fingerprint=null;
    for(;;){
      if(signal?.aborted)throw new WorkspaceError(499,'Workspace export was canceled.');
      const query=new URLSearchParams({kind:type,limit:'500',...(cursor?{afterId:cursor}:{})});
      const page=await this.request('/v1/bulk/export?'+query,{signal});
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      if(catalogScope(page?.scope)!==authority||page?.format!=='roofus-record-export-page-v1'||page.kind!==type||
         !catalogUuid(page.exportId)||typeof page.pageSha256!=='string'||!/^[0-9a-f]{64}$/.test(page.pageSha256)||
         typeof page.capturedAt!=='string'||!Number.isFinite(Date.parse(page.capturedAt)))throw new WorkspaceError(503,'The tenant export page could not be verified.');
      validateCatalogPage(page,type,expected,authority,cursor,500);
      if(fingerprint!==null&&page.catalogFingerprint!==fingerprint)throw new WorkspaceError(409,'Records changed while exporting. Refresh and try again.');
      fingerprint=page.catalogFingerprint;
      const bytes=new TextEncoder().encode(JSON.stringify(page.records)),digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      if(Array.from(digest,value=>value.toString(16).padStart(2,'0')).join('')!==page.pageSha256)throw new WorkspaceError(503,'The tenant export page checksum did not match.');
      records.push(...page.records);if(typeof onProgress==='function')onProgress(records.length);
      if(page.nextCursor===null){if(typeof onComplete==='function')onComplete(fingerprint);return records;}
      cursor=page.nextCursor.toLowerCase();
    }
  }
  async #listCatalog(type,{expectedScope,onProgress,onComplete,signal}={}){
    const epoch=this.#epoch,expected=expectedScope??await this.session(),authority=catalogScope(expected);
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    const records=[];let cursor=null,fingerprint=null;
    for(;;){
      if(signal?.aborted)throw new WorkspaceError(499,'Workspace loading was canceled.');
      const page=await this.request(`/v1/workspace-catalog/${type}?limit=500`+(cursor?'&cursor='+encodeURIComponent(cursor):''),{signal});
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      if(signal?.aborted)throw new WorkspaceError(499,'Workspace loading was canceled.');
      validateCatalogPage(page,type,expected,authority,cursor,500);
      if(fingerprint!==null&&page.catalogFingerprint!==fingerprint)throw new WorkspaceError(409,'Records changed while loading. Refresh and try again.');
      fingerprint=page.catalogFingerprint;
      records.push(...page.records);if(typeof onProgress==='function')onProgress(records.length);
      if(page.nextCursor===null){if(typeof onComplete==='function')onComplete(fingerprint);return records;}cursor=page.nextCursor.toLowerCase();
    }
  }
  async recheckCatalogs({expectedScope,fingerprints,signal}={}){
    const epoch=this.#epoch,authority=catalogScope(expectedScope),types=Object.keys(fingerprints??{});
    if(!types.length)return;
    for(const type of types){kind(type);if(typeof fingerprints[type]!=='string'||!/^[0-9a-f]{64}$/.test(fingerprints[type]))throw new WorkspaceError(503,'The workspace catalog could not be verified.');}
    if(signal?.aborted)throw new WorkspaceError(499,'Workspace loading was canceled.');
    const result=await this.request('/v1/workspace-catalog/check',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':this.#csrf},body:JSON.stringify({kinds:types}),signal});
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    if(signal?.aborted)throw new WorkspaceError(499,'Workspace loading was canceled.');
    if(catalogScope(result?.scope)!==authority)throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
    if(!result?.fingerprints||typeof result.fingerprints!=='object'||Array.isArray(result.fingerprints)||Object.keys(result.fingerprints).sort().join('|')!==[...types].sort().join('|'))throw new WorkspaceError(503,'The workspace catalog could not be verified.');
    for(const type of types){const value=result.fingerprints[type];if(typeof value!=='string'||!/^[0-9a-f]{64}$/.test(value))throw new WorkspaceError(503,'The workspace catalog could not be verified.');if(value!==fingerprints[type])throw new WorkspaceError(409,'Records changed while loading. Refresh and try again.');}
  }
  async all(path){
    const epoch=this.#epoch,records=[],authority=catalogScope(await this.#initialListAuthority());let afterId=null,pages=0;
    for(;;){
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      const data=await this.request(path+'?limit=100'+(afterId?'&afterId='+encodeURIComponent(afterId):''));
      pages++;
      if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
      if(!Array.isArray(data?.records)||data.records.length>100||!(data.nextCursor===null||catalogUuid(data.nextCursor)))throw new WorkspaceError(503,'The workspace returned an invalid record list.');
      let last=afterId;
      for(const record of data.records){
        if(!record||!catalogUuid(record.id)||(last&&record.id.toLowerCase()<=last))throw new WorkspaceError(503,'The workspace returned an invalid record list.');
        last=record.id.toLowerCase();
      }
      if(data.nextCursor!==null&&(!data.records.length||data.nextCursor.toLowerCase()!==last))throw new WorkspaceError(503,'The workspace returned an invalid record cursor.');
      records.push(...data.records);
      if(data.nextCursor===null){
        if(pages>1){
          const current=catalogScope(await this.session());
          if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
          if(current!==authority)throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
        }
        return records;
      }
      afterId=last;
    }
  }
  get(type,recordId){return this.request(`/v1/operating-records/${kind(type)}/${id(recordId)}`);}
  async jobIdentityCheck(recordId,payload,revision){
    if(!Number.isSafeInteger(revision)||revision<1)throw new WorkspaceError(400,'A current job revision is required.');
    if(!payload||typeof payload!=='object')throw new WorkspaceError(400,'Choose a branch, customer and property.');
    const input={branchId:id(payload.branchId),customerId:id(payload.customerId),propertyId:id(payload.propertyId)};
    const result=await this.mutate(`/v1/operating-records/jobs/${id(recordId)}/identity-check`,{payload:input,headers:{'if-match':`"${revision}"`}});
    if(!result||result.revision!==revision||result.advisory!==true||!['no_change','allowed_at_check','retained_dependency'].includes(result.status))throw new WorkspaceError(503,'The identity review could not be verified.');
    return result;
  }
  async jobIdentityRequests(jobId){
    const records=[],job=id(jobId);let afterId;
    for(let page=0;page<100;page++){
      const query=new URLSearchParams({jobId:job,limit:'100',...(afterId?{afterId}:{})}),result=await this.request('/v1/job-identity-requests?'+query);
      if(!Array.isArray(result?.records))throw new WorkspaceError(503,'The identity request list could not be verified.');
      records.push(...result.records);if(!result.nextCursor)return {records};if(result.nextCursor===afterId)break;afterId=id(result.nextCursor);
    }
    throw new WorkspaceError(503,'Identity request history is too large to load.');
  }
  jobIdentityRequest(recordId){return this.request('/v1/job-identity-requests/'+id(recordId));}
  async jobIdentityRequestVersions(recordId){
    const records=[],record=id(recordId);let afterVersion=0;
    for(let page=0;page<100;page++){
      const result=await this.request('/v1/job-identity-requests/'+record+'/versions?'+new URLSearchParams({limit:'100',afterVersion:String(afterVersion)}));
      if(!Array.isArray(result?.records))throw new WorkspaceError(503,'The identity request history could not be verified.');
      records.push(...result.records);if(!result.nextVersion)return {records};if(!Number.isSafeInteger(result.nextVersion)||result.nextVersion<=afterVersion)break;afterVersion=result.nextVersion;
    }
    throw new WorkspaceError(503,'Identity request history is too large to load.');
  }
  jobIdentityRequestCommand(action,payload,key,record){
    if(!['create','submit','review','reject','withdraw','apply'].includes(action))throw new WorkspaceError(400,'Invalid identity request action.');
    if(typeof key!=='string'||!key.trim())throw new WorkspaceError(400,'A stable command key is required.');
    if(action!=='create'&&(!record||!Number.isSafeInteger(record.revision)||record.revision<1))throw new WorkspaceError(400,'A current request revision is required.');
    return this.mutate('/v1/job-identity-requests'+(action==='create'?'':'/'+id(record.id)+'/'+action),{payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});
  }
  create(type,payload,key){return this.mutate(`/v1/operating-records/${kind(type)}`,{payload,headers:{'idempotency-key':key}});}
  edit(type,recordId,payload,revision){return this.mutate(`/v1/operating-records/${kind(type)}/${id(recordId)}`,{method:'PATCH',payload,headers:{'if-match':`"${revision}"`}});}
  documents(jobId,type='jobs'){return this.all(documentPath(jobId,type));}
  scanning(options={}){return this.request('/v1/documents/scanning-availability',options);}
  versions(jobId,documentId,type='jobs'){return this.all(`${documentPath(jobId,type)}/${id(documentId)}/versions`);}
  upload(jobId,file,key,document,type='jobs'){
    if(!file||typeof file.name!=='string'||!/^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,159}$/.test(file.name)||file.name.includes('..')||file.name.trim()!==file.name)throw new WorkspaceError(400,'Rename the file using English letters, numbers, spaces, dots, hyphens or underscores (up to 160 characters).');
    const csv=/\.csv$/i.test(file.name)&&['','text/csv','text/plain','application/vnd.ms-excel'].includes(file.type),mediaType=csv?'text/csv':file.type;
    if(!['application/pdf','image/png','image/jpeg','text/csv'].includes(mediaType)||(mediaType==='text/csv'&&!csv)||file.size<1||file.size>(csv?1024*1024:5*1024*1024))throw new WorkspaceError(400,'Choose a PDF, PNG or JPEG up to 5 MiB, or a UTF-8 CSV up to 1 MiB.');
    return this.mutate(documentPath(jobId,type)+(document?`/${id(document.id)}/versions`:''),{file,headers:{'idempotency-key':key,'x-document-name':file.name,'x-document-type':mediaType,...(document?{'if-match':`"${document.revision}"`}:{})}});
  }
  rescan(jobId,document,version,key,type='jobs'){
    if(!document||!Number.isSafeInteger(document.revision)||document.revision<1)throw new WorkspaceError(400,'A current document revision is required.');
    if(typeof key!=='string'||!key.trim())throw new WorkspaceError(400,'A stable command key is required.');
    return this.mutate(`${documentPath(jobId,type)}/${id(document.id)}/versions/${id(version.id)}/rescan`,{payload:{},headers:{'idempotency-key':key,'if-match':`"${document.revision}"`}});
  }
  download(jobId,documentId,versionId,type='jobs'){return this.request(`${documentPath(jobId,type)}/${id(documentId)}/versions/${id(versionId)}/content`,{binary:true});}
  retire(jobId,document,type='jobs'){return this.mutate(`${documentPath(jobId,type)}/${id(document.id)}`,{method:'DELETE',headers:{'if-match':`"${document.revision}"`}});}
  async logout(){try{await this.mutate('/auth/logout');}finally{this.clear();}}
}
