import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

test('tenant export retention schedules are versioned, branch-wide and independently reviewed without purge',async()=>{
 const db=await setupDatabase();let app:ReturnType<typeof createApp>|undefined;
 try{
  const tenantId=randomUUID(),entityId=randomUUID(),branchA=randomUUID(),branchB=randomUUID();
  const base={...tenantAWriter,tenantId,entityId,branchIds:[branchA,branchB]};
  await withScope(db.owner,base,async client=>{
   await client.query('INSERT INTO roof_ops.tenant(id,slug) VALUES($1,$2)',[tenantId,'p11r-'+tenantId]);
   await client.query('INSERT INTO roof_ops.legal_entity(tenant_id,id,code,name) VALUES($1,$2,$3,$4)',[tenantId,entityId,'RET','Synthetic retention']);
   await client.query('INSERT INTO roof_ops.branch(tenant_id,entity_id,id,code,name) VALUES($1,$2,$3,$4,$5),($1,$2,$6,$7,$8)',
    [tenantId,entityId,branchA,'RET-A','Retention branch A',branchB,'RET-B','Retention branch B']);
  });
  const makeMember=async(subject:string,branches:string[],extra:string[]=[])=>{
   const membership=await provisionMembership(db.owner,{issuer:'https://retention.invalid',subject,tenantId,entityId,branchIds:branches,
    grants:[...operatingGrants],operator:'test',reason:'Synthetic tenant export retention schedule'});
   if(extra.length)await withScope(db.owner,{...base,branchIds:branches,requestId:randomUUID()},client=>client.query(
    'UPDATE roof_ops.identity_member SET grants=ARRAY(SELECT DISTINCT unnest(grants || $2::text[])) WHERE id=$1',[membership.id,extra]));
   return {...base,subject:membership.id,branchIds:branches,grants:[...operatingGrants,...extra],requestId:randomUUID()};
  };
  const proposer=await makeMember('retention-proposer',[branchA,branchB],['tenant.audit:hold']);
  const reviewer=await makeMember('retention-reviewer',[branchA,branchB],['tenant.audit:review']);
  const oneBranch=await makeMember('retention-one-branch',[branchA],['tenant.audit:hold','tenant.audit:review']);
  const reader=await makeMember('retention-read-only',[branchA,branchB]);
  const oldExport=randomUUID(),holdId=randomUUID(),oldCaptured=new Date(Date.now()-400*86400000);
  await withScope(db.owner,base,async client=>{
   await client.query('INSERT INTO roof_ops.tenant_data_export_audit(tenant_id,entity_id,id,member_id,request_id,record_kind,page_limit,record_count,content_sha256,catalog_sha256,branch_ids,captured_at) '+
    'VALUES($1,$2,$3,$4,$5,\'jobs\',50,1,$6,$7,$8,$9)',
    [tenantId,entityId,oldExport,proposer.subject,randomUUID(),'a'.repeat(64),'b'.repeat(64),[branchA],oldCaptured]);
   const holdColumns='tenant_id,entity_id,id,hold_id,export_id,revision,action,actor_id,reason,request_id,record_kind,export_captured_at,branch_ids,occurred_at,event_sha256';
   await client.query(`INSERT INTO roof_ops.tenant_data_export_audit_hold_event(${holdColumns}) VALUES
    ($1,$2,$3,$4,$5,1,'hold_requested',$6,'Preserve an older export during company policy review',$7,'jobs',$8,$9,$10,$11),
    ($1,$2,$12,$4,$5,2,'hold_approved',$13,'Independent reviewer confirms the preservation hold',$14,'jobs',$8,$9,$15,$16)`,
    [tenantId,entityId,randomUUID(),holdId,oldExport,proposer.subject,randomUUID(),oldCaptured,[branchA],new Date(Date.now()-300*86400000),
     'c'.repeat(64),randomUUID(),reviewer.subject,randomUUID(),new Date(Date.now()-299*86400000),'d'.repeat(64)]);
  });
  const principals=new Map([['proposer',proposer],['reviewer',reviewer],['one-branch',oneBranch],['reader',reader]]);
  app=createApp({pool:db.pool,authenticate:async authorization=>{
   const principal=principals.get(authorization??'');if(!principal)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return principal;
  }});
  const get=(url:string,who='proposer')=>app!.inject({method:'GET',url,headers:{authorization:who}});
  const post=(payload:object,who='proposer')=>app!.inject({method:'POST',url:'/v1/tenant/export-audit/retention',headers:{authorization:who},payload});
  const setFeature=async(state:'enabled'|'disabled')=>withScope(db.owner,base,client=>client.query(
   "INSERT INTO roof_ops.tenant_feature_entitlement(tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id) "+
   "VALUES($1,'tenant.audit',$2,1,clock_timestamp(),'p11r-test','Retention schedule route gate',$3) ON CONFLICT(tenant_id,feature_code) "+
   'DO UPDATE SET state=EXCLUDED.state,revision=roof_ops.tenant_feature_entitlement.revision+1,request_id=EXCLUDED.request_id',
   [tenantId,state,randomUUID()]));
  const validProposal=(days:number,supersedesScheduleId:string|null=null)=>({action:'propose',retentionDays:days,
   effectiveAt:new Date(Date.now()+7*86400000).toISOString(),policyReference:'POL-RET-2026 § 4.2',supersedesScheduleId,
   reason:'Record the company retention schedule after policy review'});
  await setFeature('disabled');
  assert.equal((await get('/v1/tenant/export-audit/retention','proposer')).statusCode,403);
  assert.equal((await post(validProposal(365),'proposer')).statusCode,403);
  await setFeature('enabled');
  assert.equal((await get('/v1/tenant/export-audit/retention?limit=0')).statusCode,400);
  assert.equal((await get('/v1/tenant/export-audit/retention','reader')).statusCode,403);
  assert.equal((await post(validProposal(365),'one-branch')).statusCode,403,'A schedule requires current access to every active branch.');
  assert.equal((await post({...validProposal(365),action:'purge'},'proposer')).statusCode,400,'No deletion or purge command exists.');
  assert.equal((await post({...validProposal(365),unexpected:true},'proposer')).statusCode,400);
  assert.equal((await post(validProposal(0),'proposer')).statusCode,400);

  const first=await post(validProposal(365));
  assert.equal(first.statusCode,200,first.body);assert.equal(first.json().state,'awaiting_review');
  assert.equal(first.json().event.action,'schedule_proposed');assert.equal(first.json().event.scheduleVersion,1);
  const {eventSha256:firstDigest,...firstBody}=first.json().event;
  assert.equal(createHash('sha256').update(JSON.stringify(firstBody),'utf8').digest('hex'),firstDigest);
  const pendingHistory=await get('/v1/tenant/export-audit/retention?limit=10');
  assert.equal(pendingHistory.statusCode,200,pendingHistory.body);
  assert.equal(pendingHistory.json().impactPreview.pendingSchedule.beyondDurationCount,1);
  assert.equal(pendingHistory.json().impactPreview.pendingSchedule.heldConflictCount,1,'A legal hold is surfaced when a record crosses the proposed duration.');
  assert.equal((await post(validProposal(180),'proposer')).statusCode,409,'Only one proposal can be pending.');
  assert.equal((await post({action:'approve',scheduleId:first.json().event.scheduleId,expectedRevision:1,reason:'I approve my own schedule'},'proposer')).statusCode,403);
  assert.equal((await post({action:'approve',scheduleId:first.json().event.scheduleId,expectedRevision:2,reason:'Stale revision cannot approve'},'reviewer')).statusCode,400);
  const approved=await post({action:'approve',scheduleId:first.json().event.scheduleId,expectedRevision:1,
   reason:'Independent review confirms written company policy'},'reviewer');
  assert.equal(approved.statusCode,200,approved.body);assert.equal(approved.json().state,'approved');
  assert.equal(approved.json().event.revision,2);assert.equal(approved.json().event.actorId,reviewer.subject.toLowerCase());
  assert.equal((await post(validProposal(180,null),'proposer')).statusCode,409,'Successor must refer to the currently approved version.');

  const successor=await post(validProposal(180,first.json().event.scheduleId),'proposer');
  assert.equal(successor.statusCode,200,successor.body);assert.equal(successor.json().event.scheduleVersion,2);
  assert.equal((await post({action:'reject',scheduleId:successor.json().event.scheduleId,expectedRevision:1,
   reason:'Independent reviewer declines this proposed policy'},'reviewer')).statusCode,200);
  const third=await post(validProposal(730,first.json().event.scheduleId),'proposer');
  assert.equal(third.statusCode,200,third.body);assert.equal(third.json().event.scheduleVersion,3);
  const thirdApproved=await post({action:'approve',scheduleId:third.json().event.scheduleId,expectedRevision:1,
   reason:'Independent review approves the revised written policy'},'reviewer');
  assert.equal(thirdApproved.statusCode,200,thirdApproved.body);
  assert.equal((await post(validProposal(90,first.json().event.scheduleId),'proposer')).statusCode,409,'Stale supersedes reference must conflict.');

  const history=await get('/v1/tenant/export-audit/retention?limit=3');
  assert.equal(history.statusCode,200,history.body);assert.equal(history.json().latestVersion,3);
  assert.equal(history.json().approvedSchedule.scheduleId,third.json().event.scheduleId);
  assert.equal(history.json().approvedSchedule.retentionDays,730);
  assert.equal(history.json().effectiveSchedule,null,'An approved future schedule must not appear effective early.');
  assert.equal(history.json().impactPreview.approvedSchedule.beyondDurationCount,0);
  assert.equal(history.json().impactPreview.approvedSchedule.heldConflictCount,0);
  assert.equal(history.json().pendingSchedule,null);
  assert.deepEqual(history.json().events.map((event:any)=>event.action),['schedule_approved','schedule_proposed','schedule_rejected']);
  assert.equal(history.json().scope.branchIds.length,2);
  assert.equal(JSON.stringify(history.json()).toLowerCase().includes('purge'),false);
  assert.equal((await get('/v1/tenant/export-audit/retention','one-branch')).statusCode,403);
  assert.equal((await app.inject({method:'GET',url:'/ready'})).statusCode,200,'Readiness confirms protected append-only schedule storage.');
  await assert.rejects(withScope(db.pool,proposer,client=>client.query('UPDATE roof_ops.tenant_data_export_retention_event SET reason=\'Tamper schedule event\'')),{code:'42501'});
  await withScope(db.owner,base,client=>client.query('UPDATE roof_ops.tenant_data_export_retention_event SET reason=\'Tamper schedule event\' WHERE tenant_id=$1 AND entity_id=$2 AND schedule_id=$3 AND revision=2',
   [tenantId,entityId,third.json().event.scheduleId]));
  const tampered=await get('/v1/tenant/export-audit/retention');
  assert.equal(tampered.statusCode,503);assert.equal(tampered.json().error,'RETENTION_INTEGRITY');
 }finally{await app?.close();await db.close();}
});
