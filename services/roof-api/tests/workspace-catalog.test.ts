import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id,branchBId} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';
import {workspaceCatalog,workspaceCatalogCheck} from '../src/workspace-catalog/service.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

async function member(db:any,base:any,branchIds:string[],name:string){
 const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://catalog-test.invalid',subject:name,tenantId:base.tenantId,entityId:base.entityId,branchIds,grants,operator:'test',reason:'Catalog test'});
 return {...base,subject:m.id,branchIds,grants};
}
async function seedCatalog(db:any,ctx:any,branchId:string,n:number,prefix:string){
 return withScope(db.owner,ctx,async c=>{
  const customers=await c.query(`INSERT INTO roof_ops.customer(tenant_id,entity_id,id,display_name)
    SELECT $1,$2,gen_random_uuid(),$3||g FROM generate_series(1,$4::int) g RETURNING id`,[ctx.tenantId,ctx.entityId,prefix,n]);
  const customerId=customers.rows[0].id;
  const properties=await c.query(`INSERT INTO roof_ops.property(tenant_id,entity_id,id,customer_id,address_line1,city,state_code,postal_code)
    SELECT $1,$2,gen_random_uuid(),$3,'1 Test Way','Austin','TX','78701' FROM generate_series(1,$4::int) RETURNING id`,[ctx.tenantId,ctx.entityId,customerId,n]);
  const propertyId=properties.rows[0].id;
  await c.query(`INSERT INTO roof_ops.job(tenant_id,entity_id,id,branch_id,customer_id,property_id,number,name)
    SELECT $1,$2,gen_random_uuid(),$3,$4,$5,$6||g,$6||g FROM generate_series(1,$7::int) g`,[ctx.tenantId,ctx.entityId,branchId,customerId,propertyId,prefix,n]);
 });
}

test('all three catalogs traverse more than 2,000 records in bounded ordered pages',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a'),b=await member(db,tenantBWriter,[branchBId],'b');
 await seedCatalog(db,a,branchAId,2101,'Mine ');await seedCatalog(db,b,branchBId,1,'Foreign ');
 for(const kind of ['customers','properties','jobs']){
  const records:any[]=[];let cursor:string|undefined;let pages=0;let fingerprint:string|undefined;
  do{const page:any=await workspaceCatalog(db.pool,a,kind,{limit:'500',...(cursor?{cursor}:{})});pages++;
   assert.ok(page.records.length<=500);assert.match(page.catalogFingerprint,/^[a-f0-9]{64}$/);fingerprint??=page.catalogFingerprint;assert.equal(page.catalogFingerprint,fingerprint);assert.equal(page.scope.subject,a.subject);assert.equal(page.scope.tenantId,a.tenantId);assert.equal(page.scope.entityId,a.entityId);
   assert.deepEqual(page.scope.branchIds,[branchAId]);assert.deepEqual(page.scope.grants,[...new Set(a.grants)].sort());
   records.push(...page.records);cursor=page.nextCursor??undefined;if(cursor)assert.equal(cursor,page.records.at(-1).id);
  }while(cursor);
  assert.equal(pages,5);assert.equal(records.length,2101);assert.equal(new Set(records.map(x=>x.id)).size,2101);
  assert.deepEqual(records.map(x=>x.id),records.map(x=>x.id).slice().sort());assert.ok(records.every(x=>x.tenantId===a.tenantId&&x.entityId===a.entityId));
 }
 }finally{await db.close();}});

test('fingerprints change for inserts before a cursor and direct updates without revision changes',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a');await seedCatalog(db,a,branchAId,501,'Catalog ');
 const first:any=await workspaceCatalog(db.pool,a,'customers',{limit:'500'});assert.ok(first.nextCursor);const same:any=await workspaceCatalog(db.pool,a,'customers',{limit:'1'});assert.equal(same.catalogFingerprint,first.catalogFingerprint);
 const inserted='00000000-0000-4000-8000-000000000000';assert.ok(inserted<first.nextCursor);
 await withScope(db.owner,a,c=>c.query("INSERT INTO roof_ops.customer(tenant_id,entity_id,id,display_name) VALUES($1,$2,$3,'Inserted before cursor')",[a.tenantId,a.entityId,inserted]));
 const second:any=await workspaceCatalog(db.pool,a,'customers',{limit:'500',cursor:first.nextCursor});assert.notEqual(second.catalogFingerprint,first.catalogFingerprint);assert.ok(!second.records.some((x:any)=>x.id===inserted));
 await withScope(db.owner,a,c=>c.query("UPDATE roof_ops.customer SET display_name='Direct change' WHERE id=$1",[inserted]));
 const updated:any=await workspaceCatalog(db.pool,a,'customers',{limit:'1'});assert.notEqual(updated.catalogFingerprint,second.catalogFingerprint);
 }finally{await db.close();}});

test('fingerprint and page share one snapshot even if a row is inserted between the queries',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().migrationUrl,max:1});try{
 const a=await member(db,tenantAWriter,[branchAId],'a');await seedCatalog(db,a,branchAId,1,'Existing ');let inserted=false;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  const result=await (query as any)(...args);if(!inserted&&typeof args[0]==='string'&&args[0].startsWith('SELECT encode(sha256(')){inserted=true;await withScope(worker,a,o=>o.query("INSERT INTO roof_ops.customer(tenant_id,entity_id,id,display_name) VALUES($1,$2,gen_random_uuid(),'Concurrent customer')",[a.tenantId,a.entityId]));}return result;
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 const before:any=await workspaceCatalog(wrapped as any,a,'customers');assert.equal(before.records.length,1);assert.equal(inserted,true);
 const after:any=await workspaceCatalog(db.pool,a,'customers');assert.equal(after.records.length,2);assert.notEqual(after.catalogFingerprint,before.catalogFingerprint);
 }finally{await worker.end();await db.close();}});

test('final check compares all permitted families in one snapshot without cross-family skew',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().migrationUrl,max:1});try{
 const a=await member(db,tenantAWriter,[branchAId],'a');await seedCatalog(db,a,branchAId,1,'Existing ');const kinds=['customers','properties','jobs'];
 const baseline:any=await workspaceCatalogCheck(db.pool,a,kinds);let changed=false;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  const result=await (query as any)(...args);if(!changed&&typeof args[0]==='string'&&args[0].startsWith('SELECT encode(sha256(')){changed=true;await withScope(worker,a,async o=>{await o.query("UPDATE roof_ops.property SET city='Houston'");await o.query("UPDATE roof_ops.job SET name='Changed job'");});}return result;
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 const during:any=await workspaceCatalogCheck(wrapped as any,a,kinds);assert.equal(changed,true);assert.deepEqual(during.fingerprints,baseline.fingerprints);
 const after:any=await workspaceCatalogCheck(db.pool,a,kinds);assert.equal(after.fingerprints.customers,baseline.fingerprints.customers);assert.notEqual(after.fingerprints.properties,baseline.fingerprints.properties);assert.notEqual(after.fingerprints.jobs,baseline.fingerprints.jobs);
 for(const kind of kinds)assert.equal((await workspaceCatalog(db.pool,a,kind,{limit:'1'})).catalogFingerprint,after.fingerprints[kind]);
 await assert.rejects(workspaceCatalogCheck(db.pool,{...a,grants:['jobs:read']},kinds),{code:'FORBIDDEN'});
 for(const bad of [[],['jobs','jobs'],['unknown'],['jobs',null],['jobs','customers','properties','jobs']])await assert.rejects(workspaceCatalogCheck(db.pool,a,bad),{code:'INVALID_REQUEST'});
 }finally{await worker.end();await db.close();}});

test('HTTP authentication and strict parameters and current grants fail closed',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,[branchAId],'a');
 app=createApp({pool:db.pool,authenticate:async auth=>{if(!auth)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 assert.equal((await app.inject('/v1/workspace-catalog/jobs')).statusCode,401);
 const ok=await app.inject({url:'/v1/workspace-catalog/jobs?limit=1',headers:{authorization:'Bearer x'}});assert.equal(ok.statusCode,200);assert.deepEqual(ok.json().records,[]);assert.equal(ok.json().nextCursor,null);
 assert.equal((await app.inject({method:'POST',url:'/v1/workspace-catalog/check',payload:{kinds:['jobs']}})).statusCode,401);
 const check=await app.inject({method:'POST',url:'/v1/workspace-catalog/check',headers:{authorization:'Bearer x'},payload:{kinds:['jobs']}});assert.equal(check.statusCode,200);assert.match(check.json().fingerprints.jobs,/^[a-f0-9]{64}$/);
 for(const payload of [{kinds:[]},{kinds:['jobs'],extra:1},{kinds:['jobs','jobs']},{kinds:['unknown']}])assert.equal((await app.inject({method:'POST',url:'/v1/workspace-catalog/check',headers:{authorization:'Bearer x'},payload})).statusCode,400);
 assert.equal((await app.inject({method:'POST',url:'/v1/workspace-catalog/check?extra=1',headers:{authorization:'Bearer x'},payload:{kinds:['jobs']}})).statusCode,400);
 for(const path of ['/v1/workspace-catalog/unknown','/v1/workspace-catalog/jobs?limit=0','/v1/workspace-catalog/jobs?limit=501','/v1/workspace-catalog/jobs?limit=01','/v1/workspace-catalog/jobs?limit=1&limit=2','/v1/workspace-catalog/jobs?cursor=bad','/v1/workspace-catalog/jobs?extra=x'])assert.equal((await app.inject({url:path,headers:{authorization:'Bearer x'}})).statusCode,400,path);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'jobs:read') WHERE id=$1",[a.subject]);await assert.rejects(workspaceCatalog(db.pool,a,'jobs'),{code:'FORBIDDEN'});
 await db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=clock_timestamp() WHERE id=$1',[a.subject]);await assert.rejects(workspaceCatalog(db.pool,a,'customers'),{code:'FORBIDDEN'});
 }finally{await app?.close();await db.close();}});

test('catalog reports only current authority and denies branches disabled after authentication',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId,branchA2Id],'a');await seedCatalog(db,a,branchAId,1,'One ');await seedCatalog(db,a,branchA2Id,1,'Two ');
 const narrowed={...a,branchIds:[branchAId],grants:['jobs:read','scope:read']};const first:any=await workspaceCatalog(db.pool,narrowed,'jobs');assert.equal(first.records.length,1);assert.deepEqual(first.scope.branchIds,[branchAId]);assert.deepEqual(first.scope.grants,['jobs:read','scope:read']);
 await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2::uuid[] WHERE id=$1',[a.subject,[branchAId]]);const changed:any=await workspaceCatalog(db.pool,a,'jobs');assert.equal(changed.records.length,1);assert.deepEqual(changed.scope.branchIds,[branchAId]);
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));await assert.rejects(workspaceCatalog(db.pool,a,'jobs'),{code:'CATALOG_CHANGED'});
 }finally{await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await db.close();}});

test('membership and branch deactivation wait for an in-flight page then deny the next page',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().migrationUrl,max:1});try{
 const a=await member(db,tenantAWriter,[branchAId],'a');await seedCatalog(db,a,branchAId,1,'Lock ');const pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;
 for(const action of ['member','branch']){let pending:Promise<any>|undefined,triggered=false;
  const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
   const result=await (query as any)(...args);
   if(!triggered&&typeof args[0]==='string'&&args[0].startsWith('SELECT * FROM roof_ops.job WHERE')){triggered=true;
    pending=action==='member'?worker.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'jobs:read') WHERE id=$1",[a.subject]):withScope(worker,a,o=>o.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));
    const deadline=Date.now()+10000;let waiting=false;while(Date.now()<deadline){waiting=(await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting;if(waiting)break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting,true);
   }return result;};(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
  assert.equal((await workspaceCatalog(wrapped as any,a,'jobs')).records.length,1);assert.ok(pending);await pending;
  if(action==='member'){await assert.rejects(workspaceCatalog(db.pool,a,'jobs'),{code:'FORBIDDEN'});await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'jobs:read') WHERE id=$1",[a.subject]);}
  else await assert.rejects(workspaceCatalog(db.pool,a,'jobs'),{code:'CATALOG_CHANGED'});
 }
 }finally{await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await worker.end();await db.close();}});
