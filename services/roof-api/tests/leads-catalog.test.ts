import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {completedEstimateSource} from './helpers/estimate-data.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id,branchBId} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {leadsCatalog,leadsCatalogCheck} from '../src/leads-catalog/service.js';
import {crmRead} from '../src/crm/service.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

async function member(db:any,base:any,branches:string[],name:string){
 const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://leads-catalog.invalid',subject:name,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Lead catalog test'});
 return {...base,subject:m.id,branchIds:branches,grants};
}
async function seed(db:any,ctx:any,leadId:string,n:number,branchId=branchAId){
 await withScope(db.owner,ctx,c=>c.query(`INSERT INTO roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id,owner_id,title,source,stage_code,due_date,next_action)
 SELECT tenant_id,entity_id,gen_random_uuid(),$2,customer_id,property_id,owner_id,'Synthetic catalog lead '||g,source,'new','2026-10-20'::date,'Call'
 FROM roof_ops.lead CROSS JOIN generate_series(1,$3::int) g WHERE id=$1`,[leadId,branchId,n]));
}

test('lead catalog traverses 2,101 records, keeps CRM shape, and limits tenant and branch scope',async()=>{const db=await setupDatabase();try{
 const f=await completedEstimateSource(db),a=await member(db,tenantAWriter,[branchAId],'lead-a'),b=await member(db,tenantBWriter,[branchBId],'lead-b');
 await seed(db,a,f.lead.id,2100);await seed(db,a,f.lead.id,1,branchA2Id);
 const records:any[]=[];let cursor:string|undefined,digest:string|undefined,pages=0;
 do{const page=await leadsCatalog(db.pool,a,{limit:'500',...(cursor?{cursor}:{})});pages++;digest??=page.catalogFingerprint;assert.equal(page.catalogFingerprint,digest);assert.deepEqual(page.scope.branchIds,[branchAId]);records.push(...page.records);cursor=page.nextCursor??undefined;if(cursor)assert.equal(cursor,page.records.at(-1)!.id);}while(cursor);
 assert.equal(records.length,2101);assert.equal(pages,5);assert.equal(new Set(records.map(r=>r.id)).size,2101);assert.deepEqual(records.map(r=>r.id),records.map(r=>r.id).slice().sort());
 assert.ok(records.every(r=>r.branchId===branchAId));assert.ok(records.some(r=>r.dueDate==='2026-10-20'));
 const old=await crmRead(db.pool,a,'leads',{limit:'100'}),page=await leadsCatalog(db.pool,a,{limit:'100'});assert.deepEqual(page.records,old.records);
 assert.equal((await leadsCatalog(db.pool,b)).records.length,0);
 const check=await leadsCatalogCheck(db.pool,a);assert.equal(check.catalogFingerprint,digest);assert.deepEqual(check.scope.branchIds,[branchAId]);
 }finally{await db.close();}});

test('insertion before cursor and direct same-revision update change the full fingerprint',async()=>{const db=await setupDatabase();try{
 const f=await completedEstimateSource(db),a=await member(db,tenantAWriter,[branchAId],'lead-a');await seed(db,a,f.lead.id,500);
 const first=await leadsCatalog(db.pool,a,{limit:'500'});assert.ok(first.nextCursor);
 const inserted='00000000-0000-4000-8000-000000000000';assert.ok(inserted<first.nextCursor!);
 await withScope(db.owner,a,c=>c.query(`INSERT INTO roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id,owner_id,title,source,stage_code)
 SELECT tenant_id,entity_id,$2,branch_id,customer_id,property_id,owner_id,'Before cursor',source,'new' FROM roof_ops.lead WHERE id=$1`,[f.lead.id,inserted]));
 const second=await leadsCatalog(db.pool,a,{limit:'500',cursor:first.nextCursor});assert.notEqual(second.catalogFingerprint,first.catalogFingerprint);assert.ok(!second.records.some(r=>r.id===inserted));
 await withScope(db.owner,a,c=>c.query("UPDATE roof_ops.lead SET title='Direct change' WHERE id=$1",[inserted]));
 assert.notEqual((await leadsCatalogCheck(db.pool,a)).catalogFingerprint,second.catalogFingerprint);
 }finally{await db.close();}});

test('lead page and fingerprint use one snapshot when a concurrent record is inserted',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().migrationUrl,max:1});try{
 const f=await completedEstimateSource(db),a=await member(db,tenantAWriter,[branchAId],'lead-a');let inserted=false;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  const result=await (query as any)(...args);if(!inserted&&typeof args[0]==='string'&&args[0].startsWith('SELECT encode(sha256(')){inserted=true;await withScope(worker,a,o=>o.query(`INSERT INTO roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id,owner_id,title,source,stage_code) SELECT tenant_id,entity_id,gen_random_uuid(),branch_id,customer_id,property_id,owner_id,'Concurrent lead',source,'new' FROM roof_ops.lead WHERE id=$1`,[f.lead.id]));}return result;
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 const before=await leadsCatalog(wrapped as any,a);assert.equal(before.records.length,1);assert.equal(inserted,true);const after=await leadsCatalog(db.pool,a);assert.equal(after.records.length,2);assert.notEqual(before.catalogFingerprint,after.catalogFingerprint);
 }finally{await worker.end();await db.close();}});

test('HTTP requests require current membership and grant and validate exact catalog parameters',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,[branchAId],'lead-a');app=createApp({pool:db.pool,authenticate:async auth=>{if(!auth)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 assert.equal((await app.inject('/v1/leads-catalog')).statusCode,401);assert.equal((await app.inject({method:'POST',url:'/v1/leads-catalog/check',payload:{}})).statusCode,401);
 const headers={authorization:'Bearer x'};const get=await app.inject({url:'/v1/leads-catalog?limit=1',headers});assert.equal(get.statusCode,200);assert.deepEqual(get.json().records,[]);assert.equal(get.json().nextCursor,null);
 const check=await app.inject({method:'POST',url:'/v1/leads-catalog/check',headers,payload:{}});assert.equal(check.statusCode,200);assert.match(check.json().catalogFingerprint,/^[a-f0-9]{64}$/);
 for(const path of ['/v1/leads-catalog?limit=0','/v1/leads-catalog?limit=501','/v1/leads-catalog?limit=01','/v1/leads-catalog?limit=1&limit=2','/v1/leads-catalog?cursor=bad','/v1/leads-catalog?extra=x'])assert.equal((await app.inject({url:path,headers})).statusCode,400,path);
 for(const payload of [{extra:1},[],null])assert.equal((await app.inject({method:'POST',url:'/v1/leads-catalog/check',headers,payload})).statusCode,400);
 assert.equal((await app.inject({method:'POST',url:'/v1/leads-catalog/check?extra=1',headers,payload:{}})).statusCode,400);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'leads:read') WHERE id=$1",[a.subject]);await assert.rejects(leadsCatalog(db.pool,a),{code:'FORBIDDEN'});
 await db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=clock_timestamp() WHERE id=$1',[a.subject]);await assert.rejects(leadsCatalogCheck(db.pool,a),{code:'FORBIDDEN'});
 }finally{await app?.close();await db.close();}});

test('lead catalog fences assigned and active branches and reports the current scope',async()=>{const db=await setupDatabase();try{
 const f=await completedEstimateSource(db),a=await member(db,tenantAWriter,[branchAId,branchA2Id],'lead-a');await seed(db,a,f.lead.id,1,branchA2Id);
 const first=await leadsCatalog(db.pool,a);assert.equal(first.records.length,2);assert.deepEqual(first.scope.branchIds,[branchAId,branchA2Id].sort());
 await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2::uuid[] WHERE id=$1',[a.subject,[branchAId]]);const changed=await leadsCatalog(db.pool,a);assert.equal(changed.records.length,1);assert.deepEqual(changed.scope.branchIds,[branchAId]);
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));await assert.rejects(leadsCatalog(db.pool,a),{code:'CATALOG_CHANGED'});
 }finally{await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await db.close();}});

test('membership revocation and branch deactivation wait for an in-flight lead page',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().migrationUrl,max:1});try{
 const f=await completedEstimateSource(db),a=await member(db,tenantAWriter,[branchAId],'lead-a');const pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;
 for(const action of ['member','branch']){
  let pending:Promise<any>|undefined,triggered=false;
  const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
   const result=await (query as any)(...args);
   if(!triggered&&typeof args[0]==='string'&&args[0].includes('FROM roof_ops.lead l WHERE')&&args[0].includes('ORDER BY l.id LIMIT')){
    triggered=true;
    pending=action==='member'?worker.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'leads:read') WHERE id=$1",[a.subject]):withScope(worker,a,o=>o.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));
    const deadline=Date.now()+10000;let waiting=false;while(Date.now()<deadline){waiting=(await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting;if(waiting)break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting,true,'Revocation must wait for the scoped page transaction');
   }
   return result;
  };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
  assert.equal((await leadsCatalog(wrapped as any,a)).records.length,1);assert.ok(pending);await pending;
  if(action==='member'){await assert.rejects(leadsCatalog(db.pool,a),{code:'FORBIDDEN'});await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'leads:read') WHERE id=$1",[a.subject]);}
  else await assert.rejects(leadsCatalogCheck(db.pool,a),{code:'CATALOG_CHANGED'});
 }
 }finally{await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await worker.end();await db.close();}});
