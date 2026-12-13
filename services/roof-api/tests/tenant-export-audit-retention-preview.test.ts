import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

test('retention impact pages show metadata-only legal-hold exceptions to independently authorized reviewers',async()=>{
 const db=await setupDatabase();let app:ReturnType<typeof createApp>|undefined;
 try{
  const tenantId=randomUUID(),entityId=randomUUID(),branchA=randomUUID(),branchB=randomUUID();
  const base={...tenantAWriter,tenantId,entityId,branchIds:[branchA,branchB]};
  await withScope(db.owner,base,async client=>{
   await client.query('INSERT INTO roof_ops.tenant(id,slug) VALUES($1,$2)',[tenantId,'p11s-'+tenantId]);
   await client.query('INSERT INTO roof_ops.legal_entity(tenant_id,id,code,name) VALUES($1,$2,$3,$4)',[tenantId,entityId,'PRE','Synthetic preview']);
   await client.query('INSERT INTO roof_ops.branch(tenant_id,entity_id,id,code,name) VALUES($1,$2,$3,$4,$5),($1,$2,$6,$7,$8)',
    [tenantId,entityId,branchA,'PRE-A','Preview branch A',branchB,'PRE-B','Preview branch B']);
  });
  const makeMember=async(subject:string,branches:string[],extra:string[])=>{
   const membership=await provisionMembership(db.owner,{issuer:'https://retention-preview.invalid',subject,tenantId,entityId,
    branchIds:branches,grants:[...operatingGrants],operator:'test',reason:'Synthetic retention-impact review'});
   if(extra.length)await withScope(db.owner,{...base,branchIds:branches,requestId:randomUUID()},client=>client.query(
    'UPDATE roof_ops.identity_member SET grants=ARRAY(SELECT DISTINCT unnest(grants || $2::text[])) WHERE id=$1',[membership.id,extra]));
   return {...base,subject:membership.id,branchIds:branches,grants:[...operatingGrants,...extra],requestId:randomUUID()};
  };
  const owner=await makeMember('retention-preview-owner',[branchA,branchB],['tenant.audit:hold']);
  const reviewer=await makeMember('retention-preview-reviewer',[branchA,branchB],['tenant.audit:review']);
  const limited=await makeMember('retention-preview-limited',[branchA],['tenant.audit:review']);
  const readonly=await makeMember('retention-preview-reader',[branchA,branchB],[]);
  const exports=['33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111'],
   oldAt=new Date(Date.now()-800*86400000),recentAt=new Date();
  await withScope(db.owner,base,async client=>{
   for(let index=0;index<exports.length;index++)await client.query('INSERT INTO roof_ops.tenant_data_export_audit(tenant_id,entity_id,id,member_id,request_id,record_kind,page_limit,record_count,content_sha256,catalog_sha256,branch_ids,captured_at) '+
    'VALUES($1,$2,$3,$4,$5,$6,50,1,$7,$8,$9,$10)',[tenantId,entityId,exports[index],owner.subject,randomUUID(),index===2?'customers':'jobs',
     'a'.repeat(64),'b'.repeat(64),[branchA],index===2?recentAt:oldAt]);
  });
  const principals=new Map([['owner',owner],['reviewer',reviewer],['limited',limited],['readonly',readonly]]);
  app=createApp({pool:db.pool,authenticate:async authorization=>{
   const principal=principals.get(authorization??'');if(!principal)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return principal;
  }});
  const get=(url:string,who='owner')=>app!.inject({method:'GET',url,headers:{authorization:who}});
  const post=(url:string,payload:object,who='owner')=>app!.inject({method:'POST',url,headers:{authorization:who},payload});
  await withScope(db.owner,base,client=>client.query("INSERT INTO roof_ops.tenant_feature_entitlement(tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id) VALUES($1,'tenant.audit','enabled',1,clock_timestamp(),'p11s-test','Retention review route gate',$2)",[tenantId,randomUUID()]));
  const holdRequest=await post('/v1/tenant/export-audit/holds',{action:'request',exportId:exports[0],reason:'Preserve this older export for written policy review'});
  assert.equal(holdRequest.statusCode,200,holdRequest.body);
  const holdApproval=await post('/v1/tenant/export-audit/holds',{action:'approve',holdId:holdRequest.json().event.holdId,expectedRevision:1,
   reason:'Independent reviewer confirms this legal hold'},'reviewer');
  assert.equal(holdApproval.statusCode,200,holdApproval.body);
  const scheduleProposal=await post('/v1/tenant/export-audit/retention',{action:'propose',retentionDays:365,
   effectiveAt:new Date(Date.now()+86400000).toISOString(),policyReference:'POL-PREVIEW-2026 § 2.1',supersedesScheduleId:null,
   reason:'Preview the company policy threshold before it takes effect'});
  assert.equal(scheduleProposal.statusCode,200,scheduleProposal.body);
  const scheduleApproval=await post('/v1/tenant/export-audit/retention',{action:'approve',scheduleId:scheduleProposal.json().event.scheduleId,expectedRevision:1,
   reason:'Independent reviewer accepts the stated effective date'},'reviewer');
  assert.equal(scheduleApproval.statusCode,200,scheduleApproval.body);
  const path=`/v1/tenant/export-audit/retention/preview?scheduleId=${scheduleProposal.json().event.scheduleId}&limit=1`;
  assert.equal((await get(path,'readonly')).statusCode,403,'Read-only audit access does not imply retention review access.');
  assert.equal((await get(path,'limited')).statusCode,403,'Review-only member without full branch scope cannot view tenant-wide detail.');
  assert.equal((await get('/v1/tenant/export-audit/retention/preview?limit=1','reviewer')).statusCode,400);
  assert.equal((await get(path+'&snapshotAt=2999-12-31T23%3A59%3A59.000Z','reviewer')).statusCode,400,'A future snapshot cannot be requested.');
  assert.equal((await get(path+'&snapshotAt=not-a-timestamp','reviewer')).statusCode,400,'A malformed snapshot cannot be requested.');
  assert.equal((await get(`/v1/tenant/export-audit/retention/preview?scheduleId=${randomUUID()}`,'reviewer')).statusCode,404);

  const first=await get(path,'reviewer');assert.equal(first.statusCode,200,first.body);
  assert.equal(first.json().schedule.scheduleId,scheduleProposal.json().event.scheduleId);
  assert.equal(first.json().totalCount,2);assert.equal(first.json().heldConflictCount,1);
  assert.equal(first.json().items.length,1);assert.equal(first.json().items[0].legalHoldActive,true);
  assert.equal(first.json().items[0].exportId,exports[0]);assert.equal(first.json().nextCursor,first.json().items[0].exportId);
  assert.match(first.json().snapshotAt,/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  const cursorWithoutSnapshot=new URLSearchParams({scheduleId:scheduleProposal.json().event.scheduleId,limit:'1',cursor:first.json().nextCursor});
  assert.equal((await get('/v1/tenant/export-audit/retention/preview?'+cursorWithoutSnapshot.toString(),'reviewer')).statusCode,400,
   'A continuation cursor cannot silently start a new snapshot.');
  const lateHold=await post('/v1/tenant/export-audit/holds',{action:'request',exportId:exports[1],reason:'Preserve a second entry after the preview snapshot'});
  assert.equal(lateHold.statusCode,200,lateHold.body);
  const lateApproval=await post('/v1/tenant/export-audit/holds',{action:'approve',holdId:lateHold.json().event.holdId,expectedRevision:1,
   reason:'Independent review confirms the later legal hold'},'reviewer');
  assert.equal(lateApproval.statusCode,200,lateApproval.body);
  const next=new URLSearchParams({scheduleId:scheduleProposal.json().event.scheduleId,limit:'1',cursor:first.json().nextCursor,snapshotAt:first.json().snapshotAt});
  const second=await get('/v1/tenant/export-audit/retention/preview?'+next.toString(),'reviewer');
  assert.equal(second.statusCode,200,second.body);assert.equal(second.json().totalCount,2);assert.equal(second.json().heldConflictCount,1);
  assert.equal(second.json().snapshotAt,first.json().snapshotAt,'The next page reuses the exact first-page snapshot.');
  assert.equal(second.json().items.length,1);assert.equal(second.json().nextCursor,null);
  assert.equal(second.json().items[0].legalHoldActive,false);assert.notEqual(second.json().items[0].exportId,first.json().items[0].exportId);
  assert.deepEqual(first.json().items[0].branchIds,[branchA]);
  assert.equal(JSON.stringify({...first.json(),...second.json()}).includes('customer name'),false,'Preview contains no exported business values.');
  const refreshed=await get(path,'reviewer');
  assert.equal(refreshed.json().items[0].exportId,exports[0],'Reading the preview never changes audit history.');
  assert.equal(refreshed.json().heldConflictCount,2,'A new snapshot includes the later legal hold.');
  const refreshedNext=new URLSearchParams({scheduleId:scheduleProposal.json().event.scheduleId,limit:'1',cursor:refreshed.json().nextCursor,snapshotAt:refreshed.json().snapshotAt});
  const refreshedSecond=await get('/v1/tenant/export-audit/retention/preview?'+refreshedNext.toString(),'reviewer');
  assert.equal(refreshedSecond.statusCode,200,refreshedSecond.body);
  assert.equal(refreshedSecond.json().heldConflictCount,2);
  assert.equal(refreshedSecond.json().items[0].exportId,exports[1]);
  assert.equal(refreshedSecond.json().items[0].legalHoldActive,true,'A refreshed page shows the later approved hold on its matching export.');
 }finally{await app?.close();await db.close();}
});
