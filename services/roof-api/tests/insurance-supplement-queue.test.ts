import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id,branchBId} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';
import {claimCommand} from '../src/claims/service.js';
import {supplementCommand,supplementRead} from '../src/supplements/service.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';
const claimData={carrier:'Queue carrier',claimReference:'Q-CLAIM',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''};
const data={title:'Queue supplement',reference:'Q-SUP',description:'',requestedCents:'123456789012345',responseCents:null,status:'submitted',observedDate:'',notes:''};
async function member(db:any,base:any,branches:string[],subject:string){const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://queue-test.invalid',subject,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Queue test'});return {...base,subject:m.id,branchIds:branches,grants};}
async function make(db:any,ctx:any,branchId:string,key:string){
 const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:key+'-customer',payload:{displayName:'Queue customer '+key}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:key+'-property',payload:{customerId:customer.id,addressLine1:'1 Queue Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:key+'-job',payload:{customerId:customer.id,propertyId:property.id,branchId,number:'JOB-'+key,name:'Queue job '+key}})).result.record;
 const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:claimData},key+'-claim')).result.record;
 const supp=(await supplementCommand(db.pool,ctx,'create',{claimId:claim.id,claimRevision:1,data},key+'-supplement')).result.record;
 return {job,claim,supp};
}
test('queue pages exact accessible records and preserves explicit observed amounts and source',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId,branchA2Id],'writer-a'),b=await member(db,tenantBWriter,[branchBId],'writer-b');
 const first=await make(db,a,branchAId,'a1'),second=await make(db,a,branchA2Id,'a2'),foreign=await make(db,b,branchBId,'b1');
 await claimCommand(db.pool,a,'update',{data:{...claimData,status:'under_review'}},'a1-claim-update',first.claim.id,1);
 await supplementCommand(db.pool,a,'update',{data:{...data,responseCents:'0',status:'response_received'}},'a2-update',second.supp.id,1);
 await editRecord(db.pool,a,{kind:'jobs',id:second.job.id,expectedRevision:1,payload:{state:'archived'}});
 const page1:any=await supplementRead(db.pool,a,'queue',{limit:1}),page2:any=await supplementRead(db.pool,a,'queue',{limit:1,cursor:page1.nextCursor});
 assert.equal(page1.items.length,1);assert.equal(page2.items.length,1);assert.equal(page2.nextCursor,null);
 const rows=[...page1.items,...page2.items];assert.deepEqual(rows.map(x=>x.id),[first.supp.id,second.supp.id].sort());assert.ok(!rows.some(x=>x.id===foreign.supp.id));
 const r1=rows.find(x=>x.id===first.supp.id),r2=rows.find(x=>x.id===second.supp.id);assert.equal(r1.sourceStale,true);assert.equal(r1.data.responseCents,null);assert.equal(r1.data.requestedCents,'123456789012345');assert.deepEqual(r1.claim,{id:first.claim.id,carrier:'Queue carrier',claimReference:'Q-CLAIM'});assert.deepEqual(r1.job,{id:first.job.id,number:'JOB-a1',name:'Queue job a1',state:first.job.state});assert.equal(r2.data.responseCents,'0');assert.equal(r2.job.state,'archived');
 assert.equal((await supplementRead(db.pool,b,'queue') as any).items.length,1);
 for(const q of [{cursor:''},{cursor:'bad'},{limit:0},{limit:101},{limit:'1e1'},{limit:['1']}])await assert.rejects(supplementRead(db.pool,a,'queue',q),{code:'INVALID_REQUEST'});
 }finally{await db.close();}});
test('queue enforces live branch membership, revocation, HTTP auth and input bounds',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,[branchAId,branchA2Id],'writer-a');const x=await make(db,a,branchAId,'a1'),y=await make(db,a,branchA2Id,'a2');
 app=createApp({pool:db.pool,authenticate:async auth=>{if(!auth)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 assert.equal((await app.inject('/v1/supplements/queue')).statusCode,401);
 const response=await app.inject({url:'/v1/supplements/queue?limit=1',headers:{authorization:'Bearer test'}});assert.equal(response.statusCode,200);assert.equal(response.json().items.length,1);
 assert.equal((await app.inject({url:'/v1/supplements/queue?unrecognized=1',headers:{authorization:'Bearer test'}})).statusCode,400);
 assert.equal((await app.inject({url:'/v1/supplements/queue?limit=1&limit=1',headers:{authorization:'Bearer test'}})).statusCode,400);
 const narrow={...a,branchIds:[branchA2Id]};assert.deepEqual((await supplementRead(db.pool,narrow,'queue') as any).items.map((z:any)=>z.id),[y.supp.id]);
 await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2::uuid[] WHERE id=$1',[a.subject,[branchAId]]);assert.deepEqual((await supplementRead(db.pool,a,'queue') as any).items.map((z:any)=>z.id),[x.supp.id]);
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));assert.equal((await supplementRead(db.pool,a,'queue') as any).items.length,0);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claims:read') WHERE id=$1",[a.subject]);await assert.rejects(supplementRead(db.pool,a,'queue'),{code:'FORBIDDEN'});
 }finally{await app?.close();await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await db.close();}});
test('queue fails closed on retained supplement corruption',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'writer-a'),x=await make(db,a,branchAId,'a1');
 await withScope(db.owner,a,c=>c.query("UPDATE roof_ops.insurance_supplement_command SET subject='tampered' WHERE record_id=$1",[x.supp.id]));
 await assert.rejects(supplementRead(db.pool,a,'queue'),{code:'SUPPLEMENT_INTEGRITY'});
 }finally{await db.close();}});
test('queue holds selected root against concurrent update until source verification finishes',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1});try{
 const a=await member(db,tenantAWriter,[branchAId],'writer-a'),x=await make(db,a,branchAId,'a1'),pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;let pending:Promise<any>|undefined;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  if(typeof args[0]==='string'&&args[0].startsWith('SELECT * FROM roof_ops.insurance_supplement_version WHERE record_id=$1 AND number=ANY')){
   pending=supplementCommand(worker,a,'update',{data:{...data,notes:'concurrent'}},'queue-race',x.supp.id,1);
   const deadline=Date.now()+10000;let waiting=false;while(Date.now()<deadline){waiting=(await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting;if(waiting)break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting,true);
  }
  return (query as any)(...args);
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 const result:any=await supplementRead(wrapped as any,a,'queue');assert.equal(result.items[0].revision,1);assert.ok(pending);assert.equal((await pending).result.record.revision,2);
 }finally{await worker.end();await db.close();}});
test('new records before a cursor appear after refresh, not in the continued page',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'writer-a');
 // A valid terminal cursor deterministically sorts after every UUID; no random draw loop.
 const cursor='ffffffff-ffff-ffff-ffff-ffffffffffff';assert.equal((await supplementRead(db.pool,a,'queue',{cursor}) as any).items.length,0);
 const inserted=await make(db,a,branchAId,'new');
 const continued:any=await supplementRead(db.pool,a,'queue',{cursor});assert.ok(!continued.items.some((x:any)=>x.id===inserted.supp.id));
 const refreshed:any=await supplementRead(db.pool,a,'queue');assert.ok(refreshed.items.some((x:any)=>x.id===inserted.supp.id));
 }finally{await db.close();}});
test('membership revocation waits for the current queue read then blocks the next one',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().migrationUrl,max:1});try{
 const a=await member(db,tenantAWriter,[branchAId],'writer-a');await make(db,a,branchAId,'a1');const pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;let pending:Promise<any>|undefined;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  if(typeof args[0]==='string'&&args[0].startsWith('SELECT s.id FROM roof_ops.insurance_supplement s')){
   pending=worker.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'supplements:read') WHERE id=$1",[a.subject]);
   const deadline=Date.now()+10000;let waiting=false;while(Date.now()<deadline){waiting=(await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting;if(waiting)break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting,true);
  }
  return (query as any)(...args);
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 assert.equal((await supplementRead(wrapped as any,a,'queue') as any).items.length,1);assert.ok(pending);await pending;
 await assert.rejects(supplementRead(db.pool,a,'queue'),{code:'FORBIDDEN'});
 }finally{await worker.end();await db.close();}});
test('queue re-reads job name and number after a rename wins before its share lock',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1});try{
 const a=await member(db,tenantAWriter,[branchAId],'writer-a'),x=await make(db,a,branchAId,'a1');let renamed=false;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  const result=await (query as any)(...args);
  if(!renamed&&typeof args[0]==='string'&&args[0].startsWith('SELECT * FROM roof_ops.job WHERE tenant_id=$1')){
   renamed=true;const changed=await editRecord(worker,a,{kind:'jobs',id:x.job.id,expectedRevision:1,payload:{name:'Renamed queue job',number:'RENAMED-1'}});assert.equal(changed.record.revision,2);
  }
  return result;
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 const result:any=await supplementRead(wrapped as any,a,'queue');assert.equal(renamed,true);assert.deepEqual(result.items[0].job,{id:x.job.id,name:'Renamed queue job',number:'RENAMED-1',state:x.job.state});
 }finally{await worker.end();await db.close();}});
