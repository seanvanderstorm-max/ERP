import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {bulkImport} from '../src/bulk-import/service.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

const sha='a'.repeat(64);
async function member(db:any,base:any,branches:string[],name:string){
 const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://bulk.invalid',subject:name,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Isolated bulk test'});
 return {...base,subject:m.id,branchIds:branches,grants};
}
const count=async(db:any,ctx:any,table:string)=>withScope(db.pool,ctx,async c=>Number((await c.query(`SELECT count(*) AS n FROM roof_ops.${table}`)).rows[0].n));

test('atomic customers create audit entries and exact cross-member replay never duplicates or exposes IDs',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a'),b=await member(db,tenantAWriter,[branchAId],'b');
 const input={kind:'customers',fileSha256:sha,chunkIndex:0,rows:[{displayName:'Bulk one'},{displayName:'Bulk two'}]};
 assert.deepEqual(await bulkImport(db.pool,a,input),{kind:'customers',chunkIndex:0,accepted:2,replayed:false});
 assert.deepEqual(await bulkImport(db.pool,b,input),{kind:'customers',chunkIndex:0,accepted:2,replayed:true});
 assert.equal(await count(db,a,'customer'),2);assert.equal(await count(db,a,'audit_event'),2);assert.equal(await count(db,a,'command_receipt'),1);
 const receipt=await withScope(db.pool,a,async c=>(await c.query('SELECT response FROM roof_ops.command_receipt')).rows[0].response);assert.deepEqual(receipt,{accepted:2});
 await assert.rejects(bulkImport(db.pool,b,{...input,rows:[{displayName:'Different'}]}),{code:'IDEMPOTENCY_CONFLICT'});assert.equal(await count(db,a,'customer'),2);
 }finally{await db.close();}});

test('failed relationship rolls back every row, audit and receipt; corrected chunk can be submitted',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a');const customer=(await createRecord(db.pool,a,{kind:'customers',key:'seed',payload:{displayName:'Seed'}})).result.record;
 const mk=(id:string)=>({customerId:id,addressLine1:'10 Test Lane',city:'Austin',stateCode:'TX',postalCode:'00123'});
 const input={kind:'properties',fileSha256:sha,chunkIndex:0,rows:[mk(customer.id),mk('00000000-0000-4000-8000-000000000099')]};
 await assert.rejects(bulkImport(db.pool,a,input),{code:'INVALID_RELATIONSHIP'});assert.equal(await count(db,a,'property'),0);assert.equal(await count(db,a,'audit_event'),1);assert.equal(await count(db,a,'command_receipt'),1);
 assert.equal((await bulkImport(db.pool,a,{...input,rows:[mk(customer.id)]})).accepted,1);assert.equal(await count(db,a,'property'),1);
 }finally{await db.close();}});

test('jobs require current grants, assigned active branch, exact existing customer and property',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a');const customer=(await createRecord(db.pool,a,{kind:'customers',key:'c',payload:{displayName:'Owner'}})).result.record;
 const property=(await createRecord(db.pool,a,{kind:'properties',key:'p',payload:{customerId:customer.id,addressLine1:'1 Road',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const payload={kind:'jobs',fileSha256:sha,chunkIndex:0,rows:[{branchId:branchA2Id,customerId:customer.id,propertyId:property.id,number:'1',name:'Roof'}]};
 await assert.rejects(bulkImport(db.pool,a,payload),{code:'FORBIDDEN'});assert.equal(await count(db,a,'job'),0);
 const input={...payload,rows:[{...payload.rows[0],branchId:branchAId}]};assert.equal((await bulkImport(db.pool,a,input)).accepted,1);
 await assert.rejects(bulkImport(db.pool,a,{...input,chunkIndex:1,rows:[{...input.rows[0],number:'2',state:'ready'}]}),{code:'INVALID_REQUEST'});
 await assert.rejects(bulkImport(db.pool,a,{...input,chunkIndex:1,rows:[{...input.rows[0],number:'2',state:'archived'}]}),{code:'INVALID_REQUEST'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'jobs:read') WHERE id=$1",[a.subject]);await assert.rejects(bulkImport(db.pool,a,input),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'jobs:read') WHERE id=$1",[a.subject]);
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));await assert.rejects(bulkImport(db.pool,a,input),{code:'FORBIDDEN'});
 }finally{await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await db.close();}});

test('all kinds require a currently assigned active branch even on replay',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a');const input={kind:'customers',fileSha256:sha,chunkIndex:0,rows:[{displayName:'Branch protected'}]};
 assert.equal((await bulkImport(db.pool,a,input)).accepted,1);
 await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2::uuid[] WHERE id=$1',[a.subject,[branchA2Id]]);await assert.rejects(bulkImport(db.pool,a,input),{code:'FORBIDDEN'});
 await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2::uuid[] WHERE id=$1',[a.subject,[branchAId]]);
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));await assert.rejects(bulkImport(db.pool,a,input),{code:'FORBIDDEN'});
 }finally{await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await db.close();}});

test('live membership revocation waits for the atomic import and denies its replay',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a');let pending:Promise<unknown>|undefined,started=false;
 const wrapped={connect:async()=>{const c=await db.pool.connect(),query=c.query.bind(c),release=c.release.bind(c);(c as any).query=async(...args:any[])=>{
  const result=await (query as any)(...args);if(!started&&typeof args[0]==='string'&&args[0].startsWith('SELECT * FROM roof_ops.lock_processing_member')){
   started=true;pending=db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=clock_timestamp() WHERE id=$1',[a.subject]);
   const first=await Promise.race([pending.then(()=>true),new Promise<boolean>(resolve=>setTimeout(()=>resolve(false),100))]);assert.equal(first,false,'Revocation must wait on membership lock');
  }return result;
 };(c as any).release=()=>{(c as any).query=query;(c as any).release=release;release();};return c;}};
 const input={kind:'customers',fileSha256:sha,chunkIndex:2,rows:[{displayName:'Scoped import'}]};assert.equal((await bulkImport(wrapped as any,a,input)).accepted,1);assert.ok(pending);await pending;
 await assert.rejects(bulkImport(db.pool,a,input),{code:'FORBIDDEN'});assert.equal(await count(db,a,'customer'),1);
 }finally{await db.close();}});

test('concurrent identical submissions serialize and tenant scope is isolated',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a'),b=await member(db,tenantAWriter,[branchAId],'b');
 const input={kind:'customers',fileSha256:sha,chunkIndex:3,rows:[{displayName:'Only once'}]};
 const result=await Promise.all([bulkImport(db.pool,a,input),bulkImport(db.pool,b,input)]);assert.deepEqual(result.map(r=>r.replayed).sort(),[false,true]);assert.equal(await count(db,a,'customer'),1);assert.equal(await count(db,a,'audit_event'),1);
 const other=await member(db,tenantBWriter,tenantBWriter.branchIds as string[],'other');assert.equal((await bulkImport(db.pool,other,input)).replayed,false);assert.equal(await count(db,other,'customer'),1);
 }finally{await db.close();}});

test('HTTP requires authentication and rejects invalid payload and parameters',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,[branchAId],'a');app=createApp({pool:db.pool,authenticate:async authorization=>{if(!authorization)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 const input={kind:'customers',fileSha256:sha,chunkIndex:0,rows:[{displayName:'Bulk HTTP'}]};assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import',payload:input})).statusCode,401);
 const headers={authorization:'Bearer test'};for(const bad of [{...input,kind:'unknown'},{...input,fileSha256:'bad'},{...input,chunkIndex:-1},{...input,rows:[]},{...input,rows:Array.from({length:101},()=>({displayName:'x'}))},{...input,extra:true}])assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import',headers,payload:bad})).statusCode,400);
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import?extra=1',headers,payload:input})).statusCode,400);assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import',headers,payload:input})).statusCode,200);
 }finally{await app?.close();await db.close();}});
