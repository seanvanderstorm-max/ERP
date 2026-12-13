import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {completedEstimateSource} from './helpers/estimate-data.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id,branchBId} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {leadFollowups} from '../src/lead-followups/service.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

async function member(db:any,base:any,branches:string[],name:string){
 const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://followups.invalid',subject:name,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Follow-up test'});
 return {...base,subject:m.id,branchIds:branches,grants};
}

test('follow-up queue counts all due leads while returning only scoped, ordered, minimal records',async()=>{const db=await setupDatabase();try{
 const f=await completedEstimateSource(db),a=await member(db,tenantAWriter,[branchAId],'followup-a'),b=await member(db,tenantBWriter,[branchBId],'followup-b');
 await withScope(db.owner,a,async c=>{
  await c.query(`UPDATE roof_ops.lead SET due_date='2026-11-02',next_action='Call' WHERE id=$1`,[f.lead.id]);
  await c.query(`INSERT INTO roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id,owner_id,title,source,stage_code,due_date,next_action)
   SELECT tenant_id,entity_id,gen_random_uuid(),branch_id,customer_id,property_id,owner_id,'Synthetic follow-up '||g,source,'new','2026-11-01','Contact'
   FROM roof_ops.lead CROSS JOIN generate_series(1,11) g WHERE id=$1`,[f.lead.id]);
  await c.query(`INSERT INTO roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id,owner_id,title,source,stage_code,due_date,next_action)
   SELECT tenant_id,entity_id,gen_random_uuid(),branch_id,customer_id,property_id,owner_id,'Due today',source,'new','2026-11-03','Call'
   FROM roof_ops.lead CROSS JOIN generate_series(1,2) WHERE id=$1`,[f.lead.id]);
  await c.query(`INSERT INTO roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id,owner_id,title,source,stage_code,due_date,next_action)
   SELECT tenant_id,entity_id,gen_random_uuid(),branch_id,customer_id,property_id,owner_id,'Future',source,'new','2026-11-04','Call'
   FROM roof_ops.lead WHERE id=$1`,[f.lead.id]);
  await c.query(`INSERT INTO roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id,owner_id,title,source,stage_code,due_date,next_action)
   SELECT tenant_id,entity_id,gen_random_uuid(),$2,customer_id,property_id,owner_id,'Other branch',source,'new','2026-10-31','Call'
   FROM roof_ops.lead WHERE id=$1`,[f.lead.id,branchA2Id]);
  await c.query(`INSERT INTO roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id,owner_id,title,source,stage_code,qualification_note,due_date,next_action)
   SELECT tenant_id,entity_id,gen_random_uuid(),branch_id,customer_id,property_id,owner_id,'Closed',source,'won','Closed',NULL,'' FROM roof_ops.lead WHERE id=$1`,[f.lead.id]);
 });
 const page=await leadFollowups(db.pool,a,{through:'2026-11-03',limit:'10'});
 assert.deepEqual(page.counts,{overdue:12,dueToday:2});assert.equal(page.records.length,10);assert.equal(page.hasMore,true);
 assert.ok(page.records.every((r:any)=>r.dueDate==='2026-11-01'&&r.nextAction==='Contact'&&Object.keys(r).sort().join(',')==='dueDate,id,nextAction,title'));
 assert.deepEqual(page.records.map((r:any)=>r.id),page.records.map((r:any)=>r.id).slice().sort());
 assert.deepEqual(page.scope.branchIds,[branchAId]);assert.ok(page.scope.grants.includes('leads:read'));
 const all=await leadFollowups(db.pool,a,{through:'2026-11-03',limit:'20'});assert.equal(all.records.length,14);assert.equal(all.hasMore,false);assert.deepEqual(all.counts,page.counts);
 assert.deepEqual((await leadFollowups(db.pool,b,{through:'2026-11-03'})).counts,{overdue:0,dueToday:0});
 }finally{await db.close();}});

test('queue requires authentication, exact inputs, live grant and active branch',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,[branchAId],'followup-a');app=createApp({pool:db.pool,authenticate:async auth=>{if(!auth)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 assert.equal((await app.inject('/v1/lead-followups?through=2026-11-03')).statusCode,401);
 const headers={authorization:'Bearer x'};
 for(const path of ['/v1/lead-followups','/v1/lead-followups?through=2026-02-30','/v1/lead-followups?through=1999-12-31','/v1/lead-followups?through=2026-11-03&limit=0','/v1/lead-followups?through=2026-11-03&limit=21','/v1/lead-followups?through=2026-11-03&limit=1&limit=2','/v1/lead-followups?through=2026-11-03&extra=x'])assert.equal((await app.inject({url:path,headers})).statusCode,400,path);
 assert.equal((await app.inject({url:'/v1/lead-followups?through=2024-02-29',headers})).statusCode,200);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'leads:read') WHERE id=$1",[a.subject]);await assert.rejects(leadFollowups(db.pool,a,{through:'2026-11-03'}),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'leads:read') WHERE id=$1",[a.subject]);
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));await assert.rejects(leadFollowups(db.pool,a,{through:'2026-11-03'}),{code:'FOLLOWUPS_CHANGED'});
 }finally{await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await app?.close();await db.close();}});

test('live grant revocation waits for an in-flight follow-up summary',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().migrationUrl,max:1});try{
 await completedEstimateSource(db);const a=await member(db,tenantAWriter,[branchAId],'followup-a'),pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;let pending:Promise<any>|undefined,triggered=false;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  const result=await (query as any)(...args);if(!triggered&&typeof args[0]==='string'&&args[0].startsWith('SELECT id,title,to_char')){triggered=true;pending=worker.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'leads:read') WHERE id=$1",[a.subject]);const deadline=Date.now()+10000;let waiting=false;while(Date.now()<deadline){waiting=(await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting;if(waiting)break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting,true);}
  return result;};(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 await leadFollowups(wrapped as any,a,{through:'2026-11-03'});assert.ok(pending);await pending;await assert.rejects(leadFollowups(db.pool,a,{through:'2026-11-03'}),{code:'FORBIDDEN'});
 }finally{await worker.end();await db.close();}});
