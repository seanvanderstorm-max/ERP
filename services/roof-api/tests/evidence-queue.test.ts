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
import {supplementCommand} from '../src/supplements/service.js';
import {evidenceCommand,evidenceRead} from '../src/supplement-evidence/service.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';
const claimData={carrier:'Queue Evidence Carrier',claimReference:'EQ-CLAIM',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''};
const suppData={title:'Queue Evidence Supplement',reference:'',description:'',requestedCents:'12300',responseCents:null,status:'draft',observedDate:'',notes:''};
const data={title:'Queue Evidence Item',category:'Photos',status:'needed',dueDate:'2028-01-01',notes:''};
async function member(db:any,base:any,branches:string[],subject:string){const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://evidence-queue-test.invalid',subject,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Evidence queue test'});return {...base,subject:m.id,branchIds:branches,grants};}
async function make(db:any,ctx:any,branchId:string,key:string){
 const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:key+'-c',payload:{displayName:'Evidence queue customer '+key}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:key+'-p',payload:{customerId:customer.id,addressLine1:'1 Example Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:key+'-j',payload:{customerId:customer.id,propertyId:property.id,branchId,number:'EQ-'+key,name:'Evidence queue job '+key}})).result.record;
 const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:claimData},key+'-claim')).result.record;
 const supplement=(await supplementCommand(db.pool,ctx,'create',{claimId:claim.id,claimRevision:1,data:suppData},key+'-supp')).result.record;
 return {job,claim,supplement};
}
async function item(db:any,ctx:any,source:any,key:string,d:any=data){return (await evidenceCommand(db.pool,ctx,'create',{supplementId:source.supplement.id,supplementRevision:source.supplement.revision,data:d},key)).result.record;}
test('queue filters before paging and includes only current scoped evidence with explicit dates',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId,branchA2Id],'writer-a'),b=await member(db,tenantBWriter,[branchBId],'writer-b');
 const one=await make(db,a,branchAId,'one'),two=await make(db,a,branchA2Id,'two'),foreign=await make(db,b,branchBId,'other');
 const first=await item(db,a,one,'first'),second=await item(db,a,two,'second',{...data,dueDate:'2027-06-01'}),undated=await item(db,a,one,'undated',{...data,dueDate:''});
 await item(db,a,one,'closed',{...data,status:'obtained',dueDate:'2027-01-01'});await item(db,b,foreign,'foreign');
 await supplementCommand(db.pool,a,'update',{data:{...suppData,status:'prepared'}},'source-change',one.supplement.id,1);
 await editRecord(db.pool,a,{kind:'jobs',id:two.job.id,expectedRevision:1,payload:{state:'archived'}});
 const p1:any=await evidenceRead(db.pool,a,'queue',{limit:1,status:'needed',through:'2028-01-01'}),p2:any=await evidenceRead(db.pool,a,'queue',{limit:1,status:'needed',through:'2028-01-01',cursor:p1.nextCursor});
 assert.equal(p1.items.length,1);assert.equal(p2.items.length,1);assert.equal(p2.nextCursor,null);const rows=[...p1.items,...p2.items];
 assert.deepEqual(rows.map(x=>x.id),[first.id,second.id].sort());assert.ok(!rows.some(x=>x.id===undated.id));
 const x=rows.find(x=>x.id===first.id),y=rows.find(x=>x.id===second.id);assert.equal(x.sourceStale,true);assert.deepEqual(x.claim,{id:one.claim.id,carrier:'Queue Evidence Carrier',claimReference:'EQ-CLAIM'});assert.equal(x.supplement.revision,2);assert.equal(x.supplement.title,'Queue Evidence Supplement');assert.equal(x.job.id,one.job.id);assert.equal(y.job.state,'archived');
 assert.equal((await evidenceRead(db.pool,b,'queue') as any).items.length,1);const restricted={...a,branchIds:[branchA2Id]};assert.deepEqual((await evidenceRead(db.pool,restricted,'queue',{status:'needed',through:'2028-01-01'}) as any).items.map((r:any)=>r.id),[second.id]);
 for(const q of [{status:''},{status:'approved'},{through:''},{through:'2026-02-30'},{cursor:''},{limit:0},{limit:101},{limit:'1e1'},{limit:['1']}])await assert.rejects(evidenceRead(db.pool,a,'queue',q),{code:'INVALID_REQUEST'});
 }finally{await db.close();}});
test('queue enforces authentication, live grant and active branch, and fails closed on corruption',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,[branchAId],'writer-a'),x=await make(db,a,branchAId,'one'),r=await item(db,a,x,'first');
 app=createApp({pool:db.pool,authenticate:async auth=>{if(!auth)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 assert.equal((await app.inject('/v1/supplement-evidence/queue')).statusCode,401);assert.equal((await app.inject({url:'/v1/supplement-evidence/queue?status=needed&limit=1',headers:{authorization:'Bearer test'}})).statusCode,200);
 assert.equal((await app.inject({url:'/v1/supplement-evidence/queue?status=needed&status=obtained',headers:{authorization:'Bearer test'}})).statusCode,400);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claims:read') WHERE id=$1",[a.subject]);await assert.rejects(evidenceRead(db.pool,a,'queue'),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'claims:read') WHERE id=$1",[a.subject]);await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));assert.equal((await evidenceRead(db.pool,a,'queue') as any).items.length,0);
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await withScope(db.owner,a,c=>c.query("UPDATE roof_ops.supplement_evidence_command SET subject='tampered' WHERE record_id=$1",[r.id]));await assert.rejects(evidenceRead(db.pool,a,'queue'),{code:'EVIDENCE_INTEGRITY'});
 }finally{await app?.close();await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await db.close();}});
test('a selected item moving outside a filter fails with a refreshable conflict',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1});try{
 const a=await member(db,tenantAWriter,[branchAId],'writer-a'),x=await make(db,a,branchAId,'one'),r=await item(db,a,x,'first');let changed=false;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  const result=await (query as any)(...args);if(!changed&&typeof args[0]==='string'&&args[0].startsWith('SELECT e.id FROM roof_ops.supplement_evidence e')){changed=true;await evidenceCommand(worker,a,'update',{data:{...data,status:'obtained',dueDate:'2029-01-01'}},'move-item',r.id,1);}return result;
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 await assert.rejects(evidenceRead(wrapped as any,a,'queue',{status:'needed',through:'2028-12-31'}),{code:'QUEUE_CHANGED'});assert.equal((await evidenceRead(db.pool,a,'queue',{status:'needed',through:'2028-12-31'}) as any).items.length,0);
 }finally{await worker.end();await db.close();}});
test('job labels are reread after the share lock when a rename wins the race',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().databaseUrl,max:1});try{
 const a=await member(db,tenantAWriter,[branchAId],'writer-a'),x=await make(db,a,branchAId,'one');await item(db,a,x,'first');let changed=false;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  const result=await (query as any)(...args);if(!changed&&typeof args[0]==='string'&&args[0].startsWith('SELECT * FROM roof_ops.job WHERE tenant_id=')){changed=true;await editRecord(worker,a,{kind:'jobs',id:x.job.id,expectedRevision:1,payload:{name:'Renamed Queue Job',number:'EQ-RENAMED'}});}return result;
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 const out:any=await evidenceRead(wrapped as any,a,'queue');assert.equal(out.items[0].job.name,'Renamed Queue Job');assert.equal(out.items[0].job.number,'EQ-RENAMED');
 }finally{await worker.end();await db.close();}});
test('membership revocation waits for current queue read and blocks the next request',async()=>{const db=await setupDatabase(),worker=new Pool({connectionString:databaseEnvironment().migrationUrl,max:1});try{
 const a=await member(db,tenantAWriter,[branchAId],'writer-a'),x=await make(db,a,branchAId,'one');await item(db,a,x,'first');const pid=(await worker.query('SELECT pg_backend_pid() pid')).rows[0].pid;let pending:Promise<any>|undefined;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  if(!pending&&typeof args[0]==='string'&&args[0].startsWith('SELECT e.id FROM roof_ops.supplement_evidence e')){pending=worker.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'supplements:read') WHERE id=$1",[a.subject]);const deadline=Date.now()+10000;let waiting=false;while(Date.now()<deadline){waiting=(await db.owner.query('SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) waiting',[pid])).rows[0].waiting;if(waiting)break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting,true,'revocation must wait for in-flight read');}
  return (query as any)(...args);
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 assert.equal((await evidenceRead(wrapped as any,a,'queue') as any).items.length,1);assert.ok(pending);await pending;await assert.rejects(evidenceRead(db.pool,a,'queue'),{code:'FORBIDDEN'});
 }finally{await worker.end();await db.close();}});
