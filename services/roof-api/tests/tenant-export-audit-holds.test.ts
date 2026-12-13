import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

test('tenant export audit holds require two current members, preserve revisions and remain branch-scoped',async()=>{
 const db=await setupDatabase();let app:ReturnType<typeof createApp>|undefined;
 try{
  const tenantId=randomUUID(),entityId=randomUUID(),branchA=randomUUID(),branchB=randomUUID();
  const base={...tenantAWriter,tenantId,entityId,branchIds:[branchA,branchB]};
  await withScope(db.owner,base,async client=>{
   await client.query('INSERT INTO roof_ops.tenant(id,slug) VALUES($1,$2)',[tenantId,'p11q-'+tenantId]);
   await client.query('INSERT INTO roof_ops.legal_entity(tenant_id,id,code,name) VALUES($1,$2,$3,$4)',[tenantId,entityId,'HOLD','Synthetic legal hold']);
   await client.query('INSERT INTO roof_ops.branch(tenant_id,entity_id,id,code,name) VALUES($1,$2,$3,$4,$5),($1,$2,$6,$7,$8)',
    [tenantId,entityId,branchA,'HOLD-A','Hold branch A',branchB,'HOLD-B','Hold branch B']);
  });
  const makeMember=async(subject:string,branches:string[],extra:string[]=[])=>{
   const membership=await provisionMembership(db.owner,{issuer:'https://legal-hold.invalid',subject,tenantId,entityId,branchIds:branches,
    grants:[...operatingGrants],operator:'test',reason:'Synthetic two-person legal hold workflow'});
   if(extra.length)await withScope(db.owner,{...base,branchIds:branches,requestId:randomUUID()},client=>client.query(
    'UPDATE roof_ops.identity_member SET grants=ARRAY(SELECT DISTINCT unnest(grants || $2::text[])) WHERE id=$1',[membership.id,extra]));
   return {...base,subject:membership.id,branchIds:branches,grants:[...operatingGrants,...extra],requestId:randomUUID()};
  };
  const requester=await makeMember('hold-requester',[branchA],['tenant.audit:hold','tenant.audit:review']);
  const reviewer=await makeMember('hold-reviewer',[branchA],['tenant.audit:review']);
  const anotherRequester=await makeMember('hold-requester-2',[branchA],['tenant.audit:hold']);
  const otherBranch=await makeMember('hold-other-branch',[branchB],['tenant.audit:hold','tenant.audit:review']);
  const reader=await makeMember('hold-read-only',[branchA]);
  const exportId=randomUUID();
  await withScope(db.owner,base,client=>client.query('INSERT INTO roof_ops.tenant_data_export_audit(tenant_id,entity_id,id,member_id,request_id,record_kind,page_limit,record_count,content_sha256,catalog_sha256,branch_ids) '+
   'VALUES($1,$2,$3,$4,$5,\'jobs\',50,1,$6,$7,$8)',[tenantId,entityId,exportId,requester.subject,randomUUID(),'a'.repeat(64),'b'.repeat(64),[branchA]]));
  const principals=new Map([['requester',requester],['reviewer',reviewer],['requester-2',anotherRequester],['other-branch',otherBranch],['reader',reader]]);
  app=createApp({pool:db.pool,authenticate:async authorization=>{
   const principal=principals.get(authorization??'');if(!principal)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return principal;
  }});
  const get=(url:string,who='requester')=>app!.inject({method:'GET',url,headers:{authorization:who}});
  const post=(payload:object,who='requester')=>app!.inject({method:'POST',url:'/v1/tenant/export-audit/holds',headers:{authorization:who},payload});
  const setFeature=async(state:'enabled'|'disabled')=>withScope(db.owner,base,client=>client.query(
   "INSERT INTO roof_ops.tenant_feature_entitlement(tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id) "+
   "VALUES($1,'tenant.audit',$2,1,clock_timestamp(),'p11q-test','Legal hold route gate',$3) ON CONFLICT(tenant_id,feature_code) "+
   'DO UPDATE SET state=EXCLUDED.state,revision=roof_ops.tenant_feature_entitlement.revision+1,request_id=EXCLUDED.request_id',
   [tenantId,state,randomUUID()]));
  await setFeature('disabled');
  assert.equal((await get('/v1/tenant/export-audit/holds','requester')).statusCode,403);
  assert.equal((await post({action:'request',exportId,reason:'Preserve source evidence while reviewed'},'requester')).statusCode,403);
  await setFeature('enabled');
  assert.equal((await get('/v1/tenant/export-audit/holds?limit=0','requester')).statusCode,400);
  assert.equal((await get('/v1/tenant/export-audit/holds','reader')).statusCode,403,'A read-only audit member does not inherit hold or review authority.');
  assert.equal((await post({action:'request',exportId,reason:'too short'},'requester')).statusCode,400);
  assert.equal((await post({action:'request',exportId,reason:'Preserve source evidence while reviewed',unexpected:true},'requester')).statusCode,400);

  const request=await post({action:'request',exportId,reason:'Preserve source evidence while reviewed'},'requester');
  assert.equal(request.statusCode,200,request.body);assert.equal(request.json().event.action,'hold_requested');assert.equal(request.json().event.revision,1);
  assert.match(request.json().event.eventSha256,/^[a-f0-9]{64}$/);
  const {eventSha256:requestDigest,...requestBody}=request.json().event;
  assert.equal(createHash('sha256').update(JSON.stringify(requestBody),'utf8').digest('hex'),requestDigest);
  assert.equal((await post({action:'request',exportId,reason:'A second request must not open another hold'},'requester-2')).statusCode,409,
   'The same audit entry cannot have concurrent open holds.');
  const selfReview=await post({action:'approve',holdId:request.json().event.holdId,expectedRevision:1,reason:'Review the source evidence'},'requester');
  assert.equal(selfReview.statusCode,403);assert.equal(selfReview.json().error,'SEPARATE_REVIEWER_REQUIRED');
  const approved=await post({action:'approve',holdId:request.json().event.holdId,expectedRevision:1,reason:'Independent review confirms preservation'},'reviewer');
  assert.equal(approved.statusCode,200,approved.body);assert.equal(approved.json().state,'active');assert.equal(approved.json().event.revision,2);
  assert.equal((await post({action:'request_release',holdId:request.json().event.holdId,expectedRevision:1,reason:'Stale revision should fail'},'requester')).statusCode,409);
  const releaseRequest=await post({action:'request_release',holdId:request.json().event.holdId,expectedRevision:2,reason:'The preservation need has ended'},'requester');
  assert.equal(releaseRequest.statusCode,200,releaseRequest.body);assert.equal(releaseRequest.json().state,'release_awaiting_review');
  const selfRelease=await post({action:'release',holdId:request.json().event.holdId,expectedRevision:3,reason:'I requested release myself'},'requester');
  assert.equal(selfRelease.statusCode,403);assert.equal(selfRelease.json().error,'SEPARATE_REVIEWER_REQUIRED');
  const released=await post({action:'release',holdId:request.json().event.holdId,expectedRevision:3,reason:'Independent review approves release'},'reviewer');
  assert.equal(released.statusCode,200,released.body);assert.equal(released.json().state,'released');assert.equal(released.json().event.revision,4);
  assert.equal((await post({action:'request',exportId,reason:'Another hold cannot cross branch scope'},'other-branch')).statusCode,404);
  assert.equal((await get('/v1/tenant/export-audit/holds?limit=10','other-branch')).json().events.length,0);
  const history=await get('/v1/tenant/export-audit/holds?limit=10');assert.equal(history.statusCode,200,history.body);
  assert.deepEqual(history.json().events.map((event:any)=>event.action),['hold_released','release_requested','hold_approved','hold_requested']);
  assert.equal(JSON.stringify(history.json()).includes('business customer name'),false);
  assert.equal((await app.inject({method:'GET',url:'/ready'})).statusCode,200,'Readiness confirms the protected append-only history table.');
  await assert.rejects(withScope(db.pool,requester,client=>client.query('UPDATE roof_ops.tenant_data_export_audit_hold_event SET reason=\'Tampered history event remains locked\'')),{code:'42501'});
  await withScope(db.owner,base,client=>client.query('UPDATE roof_ops.tenant_data_export_audit_hold_event SET reason=\'Tampered history event remains locked\' WHERE tenant_id=$1 AND entity_id=$2 AND hold_id=$3',
   [tenantId,entityId,request.json().event.holdId]));
  const tampered=await get('/v1/tenant/export-audit/holds?limit=10');assert.equal(tampered.statusCode,503);assert.equal(tampered.json().error,'AUDIT_HOLD_INTEGRITY');
 }finally{
  await app?.close();await db.close();
 }
});
