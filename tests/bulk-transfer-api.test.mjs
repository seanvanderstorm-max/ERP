import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';

const scope={subject:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',tenantId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',entityId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',branchIds:['dddddddd-dddd-4ddd-8ddd-dddddddddddd'],grants:['customers:read','customers:create']};
const response=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
test('a bulk run uses one fresh session, verifies each receipt and stops after logout',async()=>{
 const calls=[];const api=new WorkspaceApi(async(path,options)=>{calls.push({path,options});if(path==='/auth/session')return response({context:scope,csrfToken:'fresh'});const body=JSON.parse(options.body);return response({kind:body.kind,chunkIndex:body.chunkIndex,accepted:body.rows.length,replayed:body.chunkIndex===0});});
 const send=await api.beginBulkImport(scope);const hash='a'.repeat(64),rows=[{displayName:'Example'}];
 assert.equal((await send('customers',hash,0,rows)).replayed,true);await send('customers',hash,1,rows);
 assert.equal(calls.filter(c=>c.path==='/auth/session').length,1);assert.equal(calls[1].options.headers['x-csrf-token'],'fresh');
 assert.deepEqual(JSON.parse(calls[1].options.body),{kind:'customers',fileSha256:hash,chunkIndex:0,rows});
 api.clear();await assert.rejects(send('customers',hash,2,rows),e=>e.status===401);assert.equal(calls.length,3);
});
test('scope changes and invalid batch receipts fail closed',async()=>{
 let badReceipt=false;const api=new WorkspaceApi(async(path)=>path==='/auth/session'?response({context:scope,csrfToken:'fresh'}):response({kind:'customers',chunkIndex:0,accepted:badReceipt?0:1,replayed:false}));
 await assert.rejects(api.beginBulkImport({...scope,grants:['customers:read']}),e=>e.status===403);
 const send=await api.beginBulkImport(scope);await assert.rejects(send('customers','bad',0,[{displayName:'X'}]),e=>e.status===400);
 badReceipt=true;await assert.rejects(send('customers','a'.repeat(64),0,[{displayName:'X'}]),e=>e.status===503);
});
test('mapped imports use the dedicated route and verify exact, ordered and unique returned identities',async()=>{
 const id1='11111111-1111-4111-8111-111111111111',id2='22222222-2222-4222-8222-222222222222',rows=[{sourceId:' 001 ',record:{displayName:'One'}},{sourceId:'001',record:{displayName:'Two'}}];let receipt=[{sourceId:' 001 ',destinationId:id1},{sourceId:'001',destinationId:id2}],sent;
 const api=new WorkspaceApi(async(path,options)=>{if(path==='/auth/session')return response({context:scope,csrfToken:'fresh'});assert.equal(path,'/v1/bulk/import-mapped');sent=JSON.parse(options.body);return response({kind:'customers',chunkIndex:0,accepted:2,replayed:true,mappings:receipt});});
 const send=await api.beginBulkImport(scope,{mapped:true});const out=await send('customers','a'.repeat(64),0,rows);assert.deepEqual(out.mappings,receipt);assert.deepEqual(sent.rows,rows);
 receipt=[{sourceId:'001',destinationId:id1},{sourceId:' 001 ',destinationId:id2}];await assert.rejects(send('customers','a'.repeat(64),0,rows),e=>e.status===503);
 receipt=[{sourceId:' 001 ',destinationId:id1},{sourceId:'001',destinationId:id1}];await assert.rejects(send('customers','a'.repeat(64),0,rows),e=>e.status===503);
 receipt=[{sourceId:' 001 ',destinationId:'invalid'},{sourceId:'001',destinationId:id2}];await assert.rejects(send('customers','a'.repeat(64),0,rows),e=>e.status===503);
});
test('tenant export downloads every verified page and rejects scope, order or checksum drift',async()=>{
 const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
 const row=(recordId,displayName)=>({id:recordId,tenantId:scope.tenantId,entityId:scope.entityId,revision:1,displayName});
 const digest=records=>createHash('sha256').update(JSON.stringify(records),'utf8').digest('hex');
 const records=[[row(ids[0],'Alpha')],[row(ids[1],'Bravo')]],fingerprint='a'.repeat(64),calls=[];
 const api=new WorkspaceApi(async(path,options)=>{
  calls.push({path,options});if(path==='/auth/session')return response({context:scope,csrfToken:'fresh'});
  const cursor=new URL('http://roofus.invalid'+path).searchParams.get('afterId'),index=cursor===ids[0]?1:0,content=records[index];
  return response({format:'roofus-record-export-page-v1',kind:'customers',exportId:'33333333-3333-4333-8333-333333333333',
   records:content,nextCursor:index===0?ids[0]:null,catalogFingerprint:fingerprint,pageSha256:digest(content),capturedAt:'2026-12-05T12:00:00.000Z',scope});
 });
 await api.session();const exported=await api.tenantDataExport('customers',{expectedScope:scope});
 assert.deepEqual(exported.map(item=>item.displayName),['Alpha','Bravo']);
 assert.deepEqual(calls.slice(1).map(call=>call.path),[
  '/v1/bulk/export?kind=customers&limit=500',
  '/v1/bulk/export?kind=customers&limit=500&afterId='+ids[0]
 ]);

 const drift=new WorkspaceApi(async(path)=>path==='/auth/session'?response({context:scope,csrfToken:'fresh'}):response({
  format:'roofus-record-export-page-v1',kind:'customers',exportId:'33333333-3333-4333-8333-333333333333',
  records:records[0],nextCursor:null,catalogFingerprint:fingerprint,pageSha256:'0'.repeat(64),capturedAt:'2026-12-05T12:00:00.000Z',scope
 }));await drift.session();
 await assert.rejects(drift.tenantDataExport('customers',{expectedScope:scope}),error=>error.status===503);
});
test('tenant export audit validates tenant scope, branch scope, event metadata and pagination',async()=>{
 const cursor='Y2F0YWxvZ3xkYXRlX3BhZ2VfY3Vyc29y',calls=[],event={
  exportId:'33333333-3333-4333-8333-333333333333',actorId:scope.subject,requestId:'44444444-4444-4444-8444-444444444444',
  kind:'customers',afterId:null,nextRecordId:null,pageLimit:50,recordCount:1,contentSha256:'a'.repeat(64),
  catalogFingerprint:'b'.repeat(64),branchIds:[...scope.branchIds],capturedAt:'2026-12-05T12:00:00.000Z'
 };
 const api=new WorkspaceApi(async(path)=>{
  calls.push(path);if(path==='/auth/session')return response({context:scope,csrfToken:'fresh'});
  return response({format:'roofus-tenant-export-audit-v1',events:[event],nextCursor:cursor,
   scope:{tenantId:scope.tenantId,entityId:scope.entityId,branchIds:[...scope.branchIds]}});
 });
 const page=await api.tenantExportAudit({limit:1});
 assert.equal(page.events[0].kind,'customers');
 assert.equal(calls[1],'/v1/tenant/export-audit?limit=1');
 await api.tenantExportAudit({limit:1,cursor});
 assert.equal(calls[3],'/v1/tenant/export-audit?limit=1&cursor='+cursor);
 const outside={...event,branchIds:['eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee']};
 const denied=new WorkspaceApi(async path=>path==='/auth/session'?response({context:scope,csrfToken:'fresh'}):
  response({format:'roofus-tenant-export-audit-v1',events:[outside],nextCursor:null,
   scope:{tenantId:scope.tenantId,entityId:scope.entityId,branchIds:[...scope.branchIds]}}));
 await assert.rejects(denied.tenantExportAudit({limit:1}),error=>error.status===503);
 await assert.rejects(api.tenantExportAudit({limit:0}),error=>error.status===400);
});
test('legal-hold history validates append-only event evidence and commands carry current CSRF authority',async()=>{
 const cursor='Y3Vyc29yX2Zvcl9sZWdhbF9ob2xkX3BhZ2U',calls=[],event={
  eventId:'55555555-5555-4555-8555-555555555555',holdId:'66666666-6666-4666-8666-666666666666',
  exportId:'33333333-3333-4333-8333-333333333333',revision:1,action:'hold_requested',actorId:scope.subject,
  reason:'Preserve source evidence while reviewed',requestId:'44444444-4444-4444-8444-444444444444',recordKind:'jobs',
  exportCapturedAt:'2026-12-05T11:00:00.000Z',branchIds:[...scope.branchIds],occurredAt:'2026-12-05T12:00:00.000Z',eventSha256:'a'.repeat(64)
 };
 let payload;
 const api=new WorkspaceApi(async(path,options={})=>{
  calls.push({path,options});if(path==='/auth/session')return response({context:{...scope,grants:[...scope.grants,'scope:read','tenant.audit:hold']},csrfToken:'fresh'});
  if(path==='/v1/tenant/export-audit/holds'&&options.method==='POST'){
   payload=JSON.parse(options.body);return response({format:'roofus-tenant-export-audit-hold-command-v1',event:{...event,action:'hold_requested'},state:'awaiting_review'});
  }
  return response({format:'roofus-tenant-export-audit-holds-v1',events:[event],nextCursor:null,
   scope:{tenantId:scope.tenantId,entityId:scope.entityId,branchIds:[...scope.branchIds]}});
 });
 const page=await api.tenantExportAuditHolds({limit:1});assert.equal(page.events[0].holdId,event.holdId);
 assert.equal(calls[1].path,'/v1/tenant/export-audit/holds?limit=1');
 const result=await api.tenantExportAuditHold({action:'request',exportId:event.exportId,reason:event.reason});
 assert.equal(result.state,'awaiting_review');assert.deepEqual(payload,{action:'request',exportId:event.exportId,reason:event.reason});
 const post=calls.find(call=>call.path==='/v1/tenant/export-audit/holds'&&call.options.method==='POST');
 assert.equal(post.options.headers['x-csrf-token'],'fresh');
 const bad=new WorkspaceApi(async(path,options={})=>path==='/auth/session'?response({context:scope,csrfToken:'fresh'}):response({
  format:'roofus-tenant-export-audit-holds-v1',events:[{...event,branchIds:['eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee']}],nextCursor:null,
  scope:{tenantId:scope.tenantId,entityId:scope.entityId,branchIds:[...scope.branchIds]}
 }));
 await assert.rejects(bad.tenantExportAuditHolds({limit:1}),error=>error.status===503);
 await assert.rejects(api.tenantExportAuditHold({action:'release',holdId:event.holdId,expectedRevision:0,reason:event.reason}),error=>error.status===400);
});
test('tenant export retention pages verify tenant-wide schedules and commands use current CSRF authority',async()=>{
 const scheduleId='55555555-5555-4555-8555-555555555555',event={
  eventId:'66666666-6666-4666-8666-666666666666',scheduleId,scheduleVersion:1,revision:2,action:'schedule_approved',actorId:scope.subject,
  reason:'Independent review confirms the written company retention policy',requestId:'77777777-7777-4777-8777-777777777777',
  policyReference:'POL-RET-2026 § 4.2',retentionDays:365,effectiveAt:'2026-12-12T12:00:00.000Z',supersedesScheduleId:null,
  branchIds:[...scope.branchIds],occurredAt:'2026-12-05T12:00:00.000Z',eventSha256:'a'.repeat(64)
 },proposal={...event,eventId:'88888888-8888-4888-8888-888888888888',revision:1,action:'schedule_proposed',actorId:'99999999-9999-4999-8999-999999999999',
  requestId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',reason:'Record the company retention schedule after policy review',occurredAt:'2026-12-05T11:00:00.000Z'};
 const calls=[];let payload;
 const api=new WorkspaceApi(async(path,options={})=>{
  calls.push({path,options});if(path==='/auth/session')return response({context:{...scope,grants:[...scope.grants,'scope:read','tenant.audit:hold','tenant.audit:review']},csrfToken:'fresh'});
  if(path==='/v1/tenant/export-audit/retention'&&options.method==='POST'){
   payload=JSON.parse(options.body);return response({format:'roofus-tenant-export-retention-command-v1',event,state:'approved'});
  }
  return response({format:'roofus-tenant-export-retention-v1',events:[event,proposal],nextCursor:null,latestVersion:1,approvedSchedule:event,effectiveSchedule:null,pendingSchedule:null,
   impactPreview:{effectiveSchedule:null,approvedSchedule:preview,pendingSchedule:null},scope:{tenantId:scope.tenantId,entityId:scope.entityId,branchIds:[...scope.branchIds]}});
 });
 const preview={scheduleId,asOf:'2026-12-12T12:00:00.000Z',beyondDurationCount:2,heldConflictCount:1};
 const page=await api.tenantExportAuditRetention({limit:2});assert.equal(page.approvedSchedule.retentionDays,365);
 assert.equal(calls[1].path,'/v1/tenant/export-audit/retention?limit=2');
 const result=await api.tenantExportAuditRetentionCommand({action:'approve',scheduleId,expectedRevision:1,reason:event.reason});
 assert.equal(result.state,'approved');assert.deepEqual(payload,{action:'approve',scheduleId,expectedRevision:1,reason:event.reason});
 const post=calls.find(call=>call.path==='/v1/tenant/export-audit/retention'&&call.options.method==='POST');
 assert.equal(post.options.headers['x-csrf-token'],'fresh');
 const outside=new WorkspaceApi(async path=>path==='/auth/session'?response({context:scope,csrfToken:'fresh'}):response({
  format:'roofus-tenant-export-retention-v1',events:[event],nextCursor:null,
  latestVersion:1,approvedSchedule:event,effectiveSchedule:event,pendingSchedule:null,
  impactPreview:{effectiveSchedule:preview,approvedSchedule:null,pendingSchedule:null},
  scope:{tenantId:scope.tenantId,entityId:scope.entityId,branchIds:['eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee']}
 }));
 await assert.rejects(outside.tenantExportAuditRetention({limit:1}),error=>error.status===503);
 await assert.rejects(api.tenantExportAuditRetentionCommand({action:'purge',scheduleId,expectedRevision:1,reason:event.reason}),error=>error.status===400);
});
test('retention impact detail is bounded, tenant scoped, paginated and contains only export metadata',async()=>{
 const scheduleId='55555555-5555-4555-8555-555555555555',ids=['33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222'];
 const schedule={scheduleId,scheduleVersion:1,retentionDays:365,effectiveAt:'2026-12-12T12:00:00.000Z',policyReference:'POL-RET-2026 § 4.2'};
 const makePage=(index)=>({format:'roofus-tenant-export-retention-preview-v1',schedule,asOf:'2026-12-12T12:00:00.000Z',snapshotAt:'2026-12-05T12:00:00.000Z',totalCount:2,heldConflictCount:1,
  items:[{exportId:ids[index],kind:index===0?'jobs':'customers',capturedAt:'2024-01-01T00:00:00.000Z',branchIds:[...scope.branchIds],legalHoldActive:index===0}],
  nextCursor:index===0?ids[0]:null,scope:{tenantId:scope.tenantId,entityId:scope.entityId,branchIds:[...scope.branchIds]}});
 const calls=[],api=new WorkspaceApi(async(path)=>{calls.push(path);if(path==='/auth/session')return response({context:scope,csrfToken:'fresh'});
  return response(makePage(path.includes('cursor=')?1:0));});
 const first=await api.tenantExportAuditRetentionPreview({scheduleId,limit:1});
 assert.equal(first.totalCount,2);assert.equal(first.heldConflictCount,1);assert.equal(first.items[0].legalHoldActive,true);
 assert.equal(calls[1],`/v1/tenant/export-audit/retention/preview?scheduleId=${scheduleId}&limit=1`);
 const beforeInvalid=calls.length;
 await assert.rejects(api.tenantExportAuditRetentionPreview({scheduleId,limit:1,cursor:first.nextCursor}),error=>error.status===400);
 assert.equal(calls.length,beforeInvalid,'The client refuses to continue a retention review without its snapshot.');
 const second=await api.tenantExportAuditRetentionPreview({scheduleId,limit:1,cursor:first.nextCursor,snapshotAt:first.snapshotAt,priorPage:first});
 assert.equal(second.items[0].exportId,ids[1]);assert.equal(second.nextCursor,null);
 assert.equal(calls[3],`/v1/tenant/export-audit/retention/preview?scheduleId=${scheduleId}&limit=1&cursor=${ids[0]}&snapshotAt=2026-12-05T12%3A00%3A00.000Z`);
 const inconsistent=new WorkspaceApi(async path=>path==='/auth/session'?response({context:scope,csrfToken:'fresh'}):response({...makePage(1),totalCount:3}));
 await assert.rejects(inconsistent.tenantExportAuditRetentionPreview({scheduleId,limit:1,cursor:first.nextCursor,snapshotAt:first.snapshotAt,priorPage:first}),
  error=>error.status===503&&/same review snapshot/.test(error.message));
 const truncated=new WorkspaceApi(async path=>path==='/auth/session'?response({context:scope,csrfToken:'fresh'}):response({...makePage(1),items:[],nextCursor:null}));
 await assert.rejects(truncated.tenantExportAuditRetentionPreview({scheduleId,limit:1,cursor:first.nextCursor,snapshotAt:first.snapshotAt,priorPage:first}),
  error=>error.status===503&&/complete result/.test(error.message));
 const invalid=new WorkspaceApi(async path=>path==='/auth/session'?response({context:scope,csrfToken:'fresh'}):response({...makePage(0),heldConflictCount:3}));
 await assert.rejects(invalid.tenantExportAuditRetentionPreview({scheduleId,limit:1}),error=>error.status===503);
 await assert.rejects(api.tenantExportAuditRetentionPreview({scheduleId:'bad'}),error=>error.status===400);
});
