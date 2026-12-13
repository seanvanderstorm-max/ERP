import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {insertRecord} from '../src/records/repository.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';

async function member(db:any,base:any,branches:string[],subject:string){
 const grants=[...operatingGrants],created=await provisionMembership(db.owner,{issuer:'https://export.invalid',subject,tenantId:base.tenantId,
  entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Synthetic export test'});
 return {...base,subject:created.id,branchIds:branches,grants};
}
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value),'utf8').digest('hex');

test('tenant exports page without a total cap, preserve scope, hash each page, and record append-only access evidence',async()=>{
 const db=await setupDatabase();let app:ReturnType<typeof createApp>|undefined;
 try{
  const a=await member(db,tenantAWriter,[branchAId],'export-reader-a'),all=await member(db,tenantAWriter,[branchAId,branchA2Id],'export-reader-all');
  const first=await withScope(db.pool,all,c=>insertRecord(c,all,'customers',{displayName:'Export Alpha'}));
  await withScope(db.pool,all,c=>insertRecord(c,all,'customers',{displayName:'Export Bravo'}));
  const property=await withScope(db.pool,all,c=>insertRecord(c,all,'properties',{customerId:first.id,addressLine1:'100 Synthetic Way',city:'Austin',stateCode:'TX',postalCode:'78701'}));
  await withScope(db.pool,all,c=>insertRecord(c,all,'jobs',{branchId:branchAId,customerId:first.id,propertyId:property.id,number:'EXPORT-1',name:'Scoped roof'}));
  await withScope(db.pool,all,c=>insertRecord(c,all,'jobs',{branchId:branchA2Id,customerId:first.id,propertyId:property.id,number:'EXPORT-2',name:'Other branch roof'}));
  await withScope(db.pool,tenantBWriter,c=>insertRecord(c,tenantBWriter,'customers',{displayName:'Other tenant customer'}));
  app=createApp({pool:db.pool,authenticate:async authorization=>{
   if(authorization==='Bearer export-reader')return a;
   if(authorization==='Bearer export-denied')return {...a,grants:a.grants.filter((grant:string)=>grant!=='customers:read')};
   throw Object.assign(new Error('Authentication required'),{code:'UNAUTHENTICATED'});
  }});
  const headers={authorization:'Bearer export-reader'},get=(url:string,authorization=headers.authorization)=>app!.inject({url,headers:{authorization}});
  assert.equal((await get('/v1/bulk/export?kind=customers')).statusCode,200,'Unconfigured export entitlement keeps current member permissions active.');
  const pages:any[]=[];let cursor:string|undefined;
  for(;;){
   const query=new URLSearchParams({kind:'customers',limit:'1',...(cursor?{afterId:cursor}:{})});
   const response=await get('/v1/bulk/export?'+query);assert.equal(response.statusCode,200,response.body);
   const page=response.json();assert.equal(page.format,'roofus-record-export-page-v1');assert.equal(page.pageSha256,digest(page.records));
   assert.equal(page.scope.tenantId,a.tenantId);assert.equal(page.scope.entityId,a.entityId);
   assert.equal(page.records.length,1);pages.push(page);if(!page.nextCursor)break;cursor=page.nextCursor;
  }
  assert.equal(pages.length,2,'Cursor pagination returns all customer records without an aggregate-record cap.');
  assert.deepEqual(pages.flatMap(page=>page.records.map((row:any)=>row.displayName)).sort(),['Export Alpha','Export Bravo']);
  assert.ok(pages.every(page=>page.catalogFingerprint===pages[0].catalogFingerprint));
  const jobs=await get('/v1/bulk/export?kind=jobs&limit=10');assert.equal(jobs.statusCode,200);
  assert.deepEqual(jobs.json().records.map((row:any)=>row.number),['EXPORT-1'],'Job export respects the reader’s current branch scope.');
  for(const bad of ['/v1/bulk/export','/v1/bulk/export?kind=customers&limit=0','/v1/bulk/export?kind=unknown','/v1/bulk/export?kind=customers&afterId=bad','/v1/bulk/export?kind=customers&extra=1']){
   assert.equal((await get(bad)).statusCode,400,`Malformed export request ${bad} is rejected.`);
  }
  const denied=await get('/v1/bulk/export?kind=customers','Bearer export-denied');
  assert.equal(denied.statusCode,403);assert.equal(denied.json().error,'FORBIDDEN','The tenant feature does not replace record read permissions.');
  const audit=await withScope(db.owner,a,async client=>(await client.query('SELECT * FROM roof_ops.tenant_data_export_audit ORDER BY captured_at,id')).rows);
  assert.equal(audit.length,4,'Every page attempt, including an empty branch-scoped page, is recorded.');
  const customerAudit=audit.filter((row:any)=>row.record_kind==='customers');
  assert.equal(customerAudit.length,3,'The complete two-page export and the initial page request each leave page-level evidence.');
  assert.ok(customerAudit.every((row:any)=>row.member_id===a.subject&&row.request_id&&row.content_sha256&&row.catalog_sha256));
  assert.deepEqual(customerAudit.slice(1).map((row:any)=>row.content_sha256),pages.map(page=>page.pageSha256));
  const visibleAudit=await withScope(db.pool,a,client=>client.query('SELECT * FROM roof_ops.tenant_data_export_audit'));
  assert.equal(visibleAudit.rows.length,4,'Runtime audit readers can see scoped export evidence after the audit-history release.');
  await assert.rejects(withScope(db.pool,a,client=>client.query('UPDATE roof_ops.tenant_data_export_audit SET record_count=0')),{code:'42501'});
 }finally{await app?.close();await db.close();}
});

test('tenant.export is enforced only when configured and does not change ordinary list access',async()=>{
 const db=await setupDatabase();let app:ReturnType<typeof createApp>|undefined;
 try{
  const a=await member(db,tenantAWriter,[branchAId],'export-entitlement-test');
  app=createApp({pool:db.pool,authenticate:async authorization=>authorization==='Bearer export-test'?a:({...a,grants:[]})});
  const get=(authorization='Bearer export-test')=>app!.inject({url:'/v1/bulk/export?kind=customers&limit=10',headers:{authorization}});
  const list=()=>app!.inject({url:'/v1/operating-records/customers?limit=1',headers:{authorization:'Bearer export-test'}});
  const assign=async(state:'enabled'|'disabled')=>withScope(db.owner,a,client=>client.query(`INSERT INTO roof_ops.tenant_feature_entitlement
   (tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id)
   VALUES($1,'tenant.export',$2,1,clock_timestamp()-interval '1 minute','synthetic-export-test','Test export access',$3)
   ON CONFLICT(tenant_id,feature_code) DO UPDATE SET state=EXCLUDED.state,revision=roof_ops.tenant_feature_entitlement.revision+1,
    effective_at=EXCLUDED.effective_at,request_id=EXCLUDED.request_id`,[a.tenantId,state,randomUUID()]));
  assert.equal((await get()).statusCode,200);
  await assign('disabled');
  const blocked=await get();assert.equal(blocked.statusCode,403);assert.equal(blocked.json().error,'FEATURE_NOT_ENTITLED');
  assert.equal((await list()).statusCode,200,'Disabling tenant export does not remove normal customer list access.');
  await assign('enabled');assert.equal((await get()).statusCode,200);
  const denied=await get('Bearer denied');assert.equal(denied.statusCode,403);assert.equal(denied.json().error,'FORBIDDEN');
 }finally{
  await app?.close();
  await withScope(db.owner,tenantAWriter,client=>client.query("DELETE FROM roof_ops.tenant_feature_entitlement WHERE tenant_id=$1 AND feature_code='tenant.export'",[tenantAWriter.tenantId]));
  await db.close();
 }
});
