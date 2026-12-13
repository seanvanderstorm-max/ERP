import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

async function createTenant(db:any,base:any,slug:string,branchIds:string[]){
 const scope={...base,tenantId:randomUUID(),entityId:randomUUID(),branchIds};
 await withScope(db.owner,scope,async client=>{
  await client.query('INSERT INTO roof_ops.tenant(id,slug) VALUES($1,$2)',[scope.tenantId,slug+'-'+scope.tenantId]);
  await client.query('INSERT INTO roof_ops.legal_entity(tenant_id,id,code,name) VALUES($1,$2,$3,$4)',
   [scope.tenantId,scope.entityId,'AUDIT','Synthetic audit test']);
  for(let i=0;i<branchIds.length;i++)await client.query('INSERT INTO roof_ops.branch(tenant_id,entity_id,id,code,name) VALUES($1,$2,$3,$4,$5)',
   [scope.tenantId,scope.entityId,branchIds[i],'AUDIT'+i,'Synthetic audit branch']);
 });
 return scope;
}
async function member(db:any,base:any,branches:string[],subject:string){
 const created=await provisionMembership(db.owner,{issuer:'https://export-audit.invalid',subject,tenantId:base.tenantId,
  entityId:base.entityId,branchIds:branches,grants:[...operatingGrants],operator:'test',reason:'Synthetic export audit test'});
 return {...base,subject:created.id,branchIds:branches,grants:[...operatingGrants]};
}

test('tenant export audit is metadata-only, branch-filtered, cursor-stable and tenant-isolated',async()=>{
 const db=await setupDatabase();let app:ReturnType<typeof createApp>|undefined;
 try{
  const branchAId=randomUUID(),branchA2Id=randomUUID(),branchBId=randomUUID();
  const base=await createTenant(db,tenantAWriter,'p11p-audit',[branchAId,branchA2Id]);
  const baseB=await createTenant(db,tenantBWriter,'p11p-audit-b',[branchBId]);
  const a=await member(db,base,[branchAId],'audit-view-a');
  const a2=await member(db,base,[branchA2Id],'audit-view-a2');
  const all=await member(db,base,[branchAId,branchA2Id],'audit-view-all');
  const otherTenant=await member(db,baseB,[branchBId],'audit-view-other');
  const insert=async(who:any,branches:readonly string[],capturedAt:string)=>withScope(db.pool,who,c=>c.query(
   'INSERT INTO roof_ops.tenant_data_export_audit(tenant_id,entity_id,id,member_id,request_id,record_kind,page_limit,record_count,'+
   'content_sha256,catalog_sha256,branch_ids,captured_at) VALUES($1,$2,$3,$4,$5,$6,50,1,$7,$8,$9,$10)',
   [who.tenantId,who.entityId,randomUUID(),who.subject,randomUUID(),'customers','a'.repeat(64),'b'.repeat(64),branches,capturedAt]));
  await insert(a,[branchAId],'2026-12-01T12:00:00.000Z');
  await insert(a2,[branchA2Id],'2026-12-02T12:00:00.000Z');
  await insert(all,[branchAId,branchA2Id],'2026-12-03T12:00:00.000Z');
  await insert(otherTenant,[branchBId],'2026-12-04T12:00:00.000Z');
  const noAuditPermission={...a,grants:a.grants.filter((grant:string)=>grant!=='scope:read')};
  const actors=new Map([['Bearer branch-a',a],['Bearer all',all],['Bearer other-tenant',otherTenant],['Bearer no-audit',noAuditPermission]]);
  app=createApp({pool:db.pool,authenticate:async authorization=>{
   const actor=actors.get(authorization??'');
   if(!actor)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');
   return actor;
  }});
  const get=(url:string,token='Bearer branch-a')=>app!.inject({url,headers:{authorization:token}});
  const oneBranch=await get('/v1/tenant/export-audit?limit=10');
  assert.equal(oneBranch.statusCode,200,oneBranch.body);
  assert.equal(oneBranch.json().format,'roofus-tenant-export-audit-v1');
  assert.equal(oneBranch.json().events.length,1,'A branch reader only sees exports whose complete recorded scope is within current branch access.');
  assert.deepEqual(oneBranch.json().scope.branchIds,[branchAId]);
  assert.equal(oneBranch.json().events[0].kind,'customers');
  assert.equal(Object.hasOwn(oneBranch.json().events[0],'records'),false,'Audit history never returns exported records.');
  assert.equal(JSON.stringify(oneBranch.json()).includes('Export Alpha'),false);
  const setFeature=async(state:'enabled'|'disabled')=>withScope(db.owner,a,client=>client.query(
   "INSERT INTO roof_ops.tenant_feature_entitlement(tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id) "+
   "VALUES($1,'tenant.audit',$2,1,clock_timestamp(),'synthetic-audit-test','Synthetic audit feature test',$3) "+
   "ON CONFLICT(tenant_id,feature_code) DO UPDATE SET state=EXCLUDED.state,revision=roof_ops.tenant_feature_entitlement.revision+1,request_id=EXCLUDED.request_id",
   [a.tenantId,state,randomUUID()]));
  await setFeature('disabled');
  const disabled=await get('/v1/tenant/export-audit?limit=1');
  assert.equal(disabled.statusCode,403);assert.equal(disabled.json().error,'FEATURE_NOT_ENTITLED');
  await setFeature('enabled');

  const first=await get('/v1/tenant/export-audit?limit=1','Bearer all');
  assert.equal(first.statusCode,200,first.body);assert.equal(first.json().events.length,1);
  const seen=[first.json().events[0].exportId];let cursor=first.json().nextCursor;
  assert.ok(cursor);
  while(cursor){
   const page=await get('/v1/tenant/export-audit?limit=1&cursor='+encodeURIComponent(cursor),'Bearer all');
   assert.equal(page.statusCode,200,page.body);assert.equal(page.json().events.length,1);
   seen.push(page.json().events[0].exportId);cursor=page.json().nextCursor;
  }
  assert.equal(seen.length,3,'Stable captured-time and ID ordering returns every branch-visible event once.');
  assert.equal(new Set(seen).size,3);
  const other=await get('/v1/tenant/export-audit?limit=10','Bearer other-tenant');
  assert.equal(other.statusCode,200,other.body);assert.equal(other.json().events.length,1);
  assert.notEqual(other.json().events[0].exportId,seen[0],'Tenant RLS keeps other-tenant audit evidence separate.');

  for(const path of ['/v1/tenant/export-audit?limit=0','/v1/tenant/export-audit?limit=501',
   '/v1/tenant/export-audit?cursor=bad','/v1/tenant/export-audit?limit=1&unexpected=1']){
   assert.equal((await get(path)).statusCode,400,'Malformed request '+path+' is rejected.');
  }
  const denied=await get('/v1/tenant/export-audit?limit=10','Bearer no-audit');
  assert.equal(denied.statusCode,403);assert.equal(denied.json().error,'FORBIDDEN');
  assert.equal((await get('/v1/tenant/export-audit?limit=1','Bearer missing')).statusCode,401);
 }finally{
  await app?.close();
  await db.close();
 }
});
