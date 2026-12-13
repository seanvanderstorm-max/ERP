import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id,branchBId} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';
import {workspaceSearch,workspaceSearchOpen} from '../src/search/service.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

async function member(db:any,base:any,branches:string[],name:string){const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://search-test.invalid',subject:name,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Search test'});return {...base,subject:m.id,branchIds:branches,grants};}
async function customer(db:any,ctx:any,name:string,key:string){return (await createRecord(db.pool,ctx,{kind:'customers',key,payload:{displayName:name}})).result.record;}
async function job(db:any,ctx:any,branchId:string,name:string,key:string){const c=await customer(db,ctx,'Search customer '+key,key+'-c'),p=(await createRecord(db.pool,ctx,{kind:'properties',key:key+'-p',payload:{customerId:c.id,addressLine1:'1 Test Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;return (await createRecord(db.pool,ctx,{kind:'jobs',key:key+'-j',payload:{customerId:c.id,propertyId:p.id,branchId,name,number:'SEARCH-'+key}})).result.record;}

test('search is bounded, literal and scoped, includes standalone customers, and returns minimal fields',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId,branchA2Id],'a'),b=await member(db,tenantBWriter,[branchBId],'b');
 const first=await job(db,a,branchAId,'Search Alpha', 'first'),second=await job(db,a,branchA2Id,'Search Beta','second'),foreign=await job(db,b,branchBId,'Search Foreign','foreign');
 await editRecord(db.pool,a,{kind:'jobs',id:second.id,expectedRevision:1,payload:{state:'archived'}});
 const standalone=await customer(db,a,'A% literal standalone','standalone'),other=await customer(db,a,'A_ literal standalone','other');await customer(db,a,'AB ordinary','ordinary');
 const p1:any=await workspaceSearch(db.pool,a,{kind:'jobs',query:' sEaRcH ',limit:1}),p2:any=await workspaceSearch(db.pool,a,{kind:'jobs',query:'sEaRcH',cursor:p1.nextCursor,limit:1});
 const all=[...p1.items,...p2.items];assert.deepEqual(all.map(x=>x.id),[first.id,second.id].sort());assert.equal(p2.nextCursor,null);assert.ok(!all.some(x=>x.id===foreign.id));assert.equal(all.find(x=>x.id===second.id).state,'archived');assert.deepEqual(Object.keys(all[0]).sort(),['branchId','id','name','number','revision','state']);
 const pct:any=await workspaceSearch(db.pool,a,{kind:'customers',query:'a%'});assert.deepEqual(pct.items.map((x:any)=>x.id),[standalone.id]);assert.deepEqual(Object.keys(pct.items[0]).sort(),['displayName','id','revision']);
 const visibleCustomers:any=await workspaceSearch(db.pool,a,{kind:'customers',query:'Search customer'});assert.ok(visibleCustomers.items.length>=2);assert.ok(visibleCustomers.items.every((x:any)=>!x.displayName.includes('foreign')));
 const underscore:any=await workspaceSearch(db.pool,a,{kind:'customers',query:'a_'});assert.deepEqual(underscore.items.map((x:any)=>x.id),[other.id]);
 assert.deepEqual((await workspaceSearch(db.pool,a,{kind:'customers',query:"a' OR true --"})).items,[]);
 const jobsOnly={...a,grants:['jobs:read']};assert.equal((await workspaceSearch(db.pool,jobsOnly,{kind:'jobs',query:'SEARCH'})).items.length,2);await assert.rejects(workspaceSearch(db.pool,jobsOnly,{kind:'customers',query:'Search'}),{code:'FORBIDDEN'});
 const narrow={...a,branchIds:[branchAId]};assert.deepEqual((await workspaceSearch(db.pool,narrow,{kind:'jobs',query:'search'})).items.map((x:any)=>x.id),[first.id]);
 }finally{await db.close();}});

test('HTTP authentication, exact query fields, cursors and current authorization fail closed',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,[branchAId],'a');await job(db,a,branchAId,'Search Alpha','first');
 app=createApp({pool:db.pool,authenticate:async auth=>{if(!auth)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 assert.equal((await app.inject({method:'POST',url:'/v1/workspace-search',payload:{kind:'jobs',query:'se'}})).statusCode,401);
 const good=await app.inject({method:'POST',url:'/v1/workspace-search',payload:{kind:'jobs',query:'se',limit:1},headers:{authorization:'Bearer x'}});assert.equal(good.statusCode,200);assert.equal(good.json().items.length,1);
 for(const payload of [{kind:'jobs',query:'x'},{kind:'jobs',query:'  '},{kind:'jobs',query:'x'.repeat(101)},{kind:'jobs',query:'ab',limit:0},{kind:'jobs',query:'ab',limit:51},{kind:'jobs',query:'ab',limit:'2'},{kind:'jobs',query:'ab',cursor:'nope'},{kind:'other',query:'ab'},{kind:'jobs',query:'ab',extra:'x'}])assert.equal((await app.inject({method:'POST',url:'/v1/workspace-search',payload,headers:{authorization:'Bearer x'}})).statusCode,400,JSON.stringify(payload));
 assert.equal((await app.inject({method:'POST',url:'/v1/workspace-search?query=private',payload:{kind:'jobs',query:'se'},headers:{authorization:'Bearer x'}})).statusCode,400);
 assert.equal((await app.inject({url:'/v1/workspace-search?query=private&kind=jobs',headers:{authorization:'Bearer x'}})).statusCode,404);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'jobs:read') WHERE id=$1",[a.subject]);await assert.rejects(workspaceSearch(db.pool,a,{kind:'jobs',query:'search'}),{code:'FORBIDDEN'});
 await db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=clock_timestamp() WHERE id=$1',[a.subject]);await assert.rejects(workspaceSearch(db.pool,a,{kind:'customers',query:'search'}),{code:'FORBIDDEN'});
 }finally{await app?.close();await db.close();}});

test('disabled branches are excluded and deactivation after selection fails closed',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId,branchA2Id],'a');const first=await job(db,a,branchAId,'Search first','first'),second=await job(db,a,branchA2Id,'Search second','second');
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchA2Id]));assert.deepEqual((await workspaceSearch(db.pool,a,{kind:'jobs',query:'search'})).items.map((x:any)=>x.id),[first.id]);
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));let changed=false;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{const result=await (query as any)(...args);if(!changed&&typeof args[0]==='string'&&args[0].startsWith('SELECT j.id,j.branch_id FROM roof_ops.job')){changed=true;await withScope(db.owner,a,o=>o.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[result.rows[0].branch_id]));}return result;};(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 await assert.rejects(workspaceSearch(wrapped as any,a,{kind:'jobs',query:'search'}),{code:'SEARCH_CHANGED'});assert.equal(changed,true);assert.ok(second.id);
 }finally{await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=ANY($1::uuid[])',[[branchAId,branchA2Id]]));await db.close();}});

test('rename after initial search selection fails with refreshable conflict for either kind',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1});try{
 const a=await member(db,tenantAWriter,[branchAId],'a'),j=await job(db,a,branchAId,'UniqueRoof match','r'),c=await customer(db,a,'UniqueClient match','unique');
 for(const [kind,id,expected,payload,prefix] of [['jobs',j.id,'UniqueRoof',{name:'Changed job'},'SELECT j.id,j.branch_id FROM roof_ops.job'],['customers',c.id,'UniqueClient',{displayName:'Changed customer'},'SELECT id FROM roof_ops.customer']] as const){let changed=false;
  const wrapped={connect:async()=>{const client=await db.pool.connect(),query=client.query.bind(client),release=client.release.bind(client);(client as any).query=async(...args:any[])=>{const result=await (query as any)(...args);if(!changed&&typeof args[0]==='string'&&args[0].startsWith(prefix)){changed=true;await editRecord(worker,a,{kind,id,expectedRevision:1,payload});}return result;};(client as any).release=()=>{(client as any).query=query;(client as any).release=release;release();};return client;}};
  await assert.rejects(workspaceSearch(wrapped as any,a,{kind,query:expected}),{code:'SEARCH_CHANGED'});assert.equal(changed,true);
 }
 }finally{await worker.end();await db.close();}});

test('membership revocation waits for the search and blocks subsequent requests',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().migrationUrl,max:1});try{
 const a=await member(db,tenantAWriter,[branchAId],'a');await job(db,a,branchAId,'Search Alpha','first');const pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;let pending:Promise<any>|undefined;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{if(typeof args[0]==='string'&&args[0].startsWith('SELECT j.id,j.branch_id FROM roof_ops.job')){pending=worker.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'jobs:read') WHERE id=$1",[a.subject]);const deadline=Date.now()+10000;let waiting=false;while(Date.now()<deadline){waiting=(await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting;if(waiting)break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting,true);}return (query as any)(...args);};(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 assert.equal((await workspaceSearch(wrapped as any,a,{kind:'jobs',query:'search'})).items.length,1);assert.ok(pending);await pending;await assert.rejects(workspaceSearch(db.pool,a,{kind:'jobs',query:'search'}),{code:'FORBIDDEN'});
 }finally{await worker.end();await db.close();}});

test('branch deactivation waits for a locked search and hides later results',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().migrationUrl,max:1});try{
 const a=await member(db,tenantAWriter,[branchAId],'a');await job(db,a,branchAId,'Search Alpha','first');const pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;let pending:Promise<any>|undefined,started=false;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{const result=await (query as any)(...args);if(!started&&typeof args[0]==='string'&&args[0].startsWith('SELECT id FROM roof_ops.lock_billing_branch')){started=true;pending=withScope(worker,a,o=>o.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));const deadline=Date.now()+10000;let waiting=false;while(Date.now()<deadline){waiting=(await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting;if(waiting)break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting,true);}return result;};(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 assert.equal((await workspaceSearch(wrapped as any,a,{kind:'jobs',query:'search'})).items.length,1);assert.ok(pending);await pending;assert.equal((await workspaceSearch(db.pool,a,{kind:'jobs',query:'search'})).items.length,0);
 }finally{await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await worker.end();await db.close();}});

test('search result opens recheck current membership, grant, tenant and active branch atomically',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,[branchAId,branchA2Id],'a'),b=await member(db,tenantBWriter,[branchBId],'b');const mine=await job(db,a,branchAId,'Search mine','mine'),other=await job(db,a,branchA2Id,'Search other','other'),foreign=await job(db,b,branchBId,'Search foreign','foreign'),standalone=await customer(db,a,'Standalone client','standalone');
 app=createApp({pool:db.pool,authenticate:async auth=>{if(!auth)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 assert.equal((await app.inject('/v1/workspace-search/jobs/'+mine.id)).statusCode,401);
 const opened=await app.inject({url:'/v1/workspace-search/jobs/'+mine.id,headers:{authorization:'Bearer x'}});assert.equal(opened.statusCode,200);assert.equal(opened.json().id,mine.id);assert.equal(opened.json().customerId,mine.customerId);
 const found:any=await workspaceSearchOpen(db.pool,a,'customers',standalone.id);assert.equal(found.id,standalone.id);assert.equal(found.displayName,'Standalone client');
 await assert.rejects(workspaceSearchOpen(db.pool,a,'jobs',foreign.id),{code:'NOT_FOUND'});
 await assert.rejects(workspaceSearchOpen(db.pool,{...a,branchIds:[branchAId]},'jobs',other.id),{code:'NOT_FOUND'});
 await assert.rejects(workspaceSearchOpen(db.pool,{...a,grants:['customers:read']},'jobs',mine.id),{code:'FORBIDDEN'});
 assert.equal((await app.inject({url:'/v1/workspace-search/jobs/not-a-uuid',headers:{authorization:'Bearer x'}})).statusCode,400);
 assert.equal((await app.inject({url:'/v1/workspace-search/unknown/'+mine.id,headers:{authorization:'Bearer x'}})).statusCode,400);
 assert.equal((await app.inject({url:'/v1/workspace-search/jobs/'+mine.id+'?x=1',headers:{authorization:'Bearer x'}})).statusCode,400);
 await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2::uuid[] WHERE id=$1',[a.subject,[branchA2Id]]);await assert.rejects(workspaceSearchOpen(db.pool,a,'jobs',mine.id),{code:'NOT_FOUND'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'customers:read') WHERE id=$1",[a.subject]);await assert.rejects(workspaceSearchOpen(db.pool,a,'customers',standalone.id),{code:'FORBIDDEN'});
 }finally{await app?.close();await db.close();}});

test('opening a job rejects a branch disabled between lookup and lock and returns current renamed details',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1});try{
 const a=await member(db,tenantAWriter,[branchAId],'a'),j=await job(db,a,branchAId,'Search prior','j');let renamed=false;
 const rename={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{const result=await (query as any)(...args);if(!renamed&&typeof args[0]==='string'&&args[0].startsWith('SELECT id,branch_id FROM roof_ops.job')){renamed=true;await editRecord(worker,a,{kind:'jobs',id:j.id,expectedRevision:1,payload:{name:'Renamed current'}});}return result;};(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 assert.equal((await workspaceSearchOpen(rename as any,a,'jobs',j.id)).name,'Renamed current');assert.equal(renamed,true);let disabled=false;
 const deactivate={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{const result=await (query as any)(...args);if(!disabled&&typeof args[0]==='string'&&args[0].startsWith('SELECT id,branch_id FROM roof_ops.job')){disabled=true;await withScope(db.owner,a,o=>o.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));}return result;};(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 await assert.rejects(workspaceSearchOpen(deactivate as any,a,'jobs',j.id),{code:'NOT_FOUND'});assert.equal(disabled,true);
 }finally{await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await worker.end();await db.close();}});
