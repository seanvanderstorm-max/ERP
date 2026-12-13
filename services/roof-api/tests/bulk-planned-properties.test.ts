import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {bulkImport,bulkImportMapped,bulkImportReviewedProperties,bulkImportPlannedProperties} from '../src/bulk-import/service.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

const fileSha256='d'.repeat(64),missing='00000000-0000-4000-8000-000000000099';
async function member(db:any,base:any,name:string){const branches=base===tenantAWriter?[branchAId]:base.branchIds;const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://plan.invalid',subject:name,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Isolated planned import'});return {...base,subject:m.id,branchIds:branches,grants};}
async function customer(db:any,ctx:any,key:string){return (await createRecord(db.pool,ctx,{kind:'customers',key,payload:{displayName:'Synthetic '+key}})).result.record;}
const property=(customerId:string,addressLine1='1 Test Road')=>({customerId,addressLine1,city:'Austin',stateCode:'TX',postalCode:'00123'});
const row=(sourceId:string,customerId:string,address='1 Test Road')=>({sourceId,record:property(customerId,address)});
function request(chunks:ReturnType<typeof row>[][],chunkIndex:number,file=fileSha256){
 const manifest=chunks.map((rows,index)=>({count:rows.length,digest:createHash('sha256').update(JSON.stringify(['roofus-property-chunk-v1',file,index,rows.map(x=>[x.sourceId,x.record.customerId.toLowerCase(),x.record.addressLine1.trim(),x.record.city.trim(),x.record.stateCode.trim(),x.record.postalCode.trim()])])).digest('hex')}));
 return {fileSha256:file,manifest,chunkIndex,rows:chunks[chunkIndex]};
}
const count=async(db:any,ctx:any,table:string)=>withScope(db.pool,ctx,async c=>Number((await c.query(`SELECT count(*) AS n FROM roof_ops.${table}`)).rows[0].n));

test('ordered plan binds every chunk and replays exact values across authorized members',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),b=await member(db,tenantAWriter,'b'),c=await customer(db,a,'c'),chunks=[[row(' 001 ',c.id)],[row('002',c.id,'2 Test')]];
 await assert.rejects(bulkImportPlannedProperties(db.pool,a,request(chunks,1)),{code:'IDEMPOTENCY_CONFLICT'});
 const first=await bulkImportPlannedProperties(db.pool,a,request(chunks,0));assert.equal(first.replayed,false);assert.equal(first.mappings[0]!.sourceId,' 001 ');
 assert.deepEqual((await bulkImportPlannedProperties(db.pool,b,request(chunks,0))).mappings,first.mappings);
 await assert.rejects(bulkImportPlannedProperties(db.pool,a,{...request(chunks,1),rows:[row('002',c.id,'Changed')]}),{code:'INVALID_REQUEST'});
 const changed=[[...chunks[0]!],[row('002',c.id,'Other')]];await assert.rejects(bulkImportPlannedProperties(db.pool,a,request(changed,1)),{code:'IDEMPOTENCY_CONFLICT'});
 const second=await bulkImportPlannedProperties(db.pool,a,request(chunks,1));assert.equal(second.replayed,false);assert.equal(await count(db,a,'property'),2);assert.equal(await count(db,a,'audit_event'),3);
 }finally{await db.close();}});

test('failed first chunk rolls back plan reservation and later invalid/duplicate chunks leave earlier commits intact',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),c=await customer(db,a,'c');
 const invalid=[[row('x',missing)],[row('y',c.id)]];await assert.rejects(bulkImportPlannedProperties(db.pool,a,request(invalid,0)),{code:'INVALID_RELATIONSHIP'});assert.equal(await count(db,a,'property'),0);assert.equal(await count(db,a,'command_receipt'),1);
 const dup=[[row('x',c.id)],[row('x',c.id,'2 Test')]];await bulkImportPlannedProperties(db.pool,a,request(dup,0));await assert.rejects(bulkImportPlannedProperties(db.pool,a,request(dup,1)),{code:'IDEMPOTENCY_CONFLICT'});assert.equal(await count(db,a,'property'),1);
 }finally{await db.close();}});

test('legacy, mapped and single-batch modes conflict in both directions for the entire file',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),c=await customer(db,a,'c'),one=row('x',c.id),chunks=[[one],[row('y',c.id)]];
 await bulkImportPlannedProperties(db.pool,a,request(chunks,0));for(const index of [0,7]){
  await assert.rejects(bulkImport(db.pool,a,{kind:'properties',fileSha256,chunkIndex:index,rows:[one.record]}),{code:'IDEMPOTENCY_CONFLICT'});
  await assert.rejects(bulkImportMapped(db.pool,a,{kind:'properties',fileSha256,chunkIndex:index,rows:[one]}),{code:'IDEMPOTENCY_CONFLICT'});
 }await assert.rejects(bulkImportReviewedProperties(db.pool,a,{fileSha256,rows:[one]}),{code:'IDEMPOTENCY_CONFLICT'});
 const old='e'.repeat(64);await bulkImport(db.pool,a,{kind:'properties',fileSha256:old,chunkIndex:8,rows:[one.record]});await assert.rejects(bulkImportPlannedProperties(db.pool,a,request(chunks,0,old)),{code:'IDEMPOTENCY_CONFLICT'});
 const single='f'.repeat(64);await bulkImportReviewedProperties(db.pool,a,{fileSha256:single,rows:[one]});await assert.rejects(bulkImportPlannedProperties(db.pool,a,request(chunks,0,single)),{code:'IDEMPOTENCY_CONFLICT'});
 }finally{await db.close();}});

test('simultaneous planned and legacy submissions are mutually exclusive',async()=>{const db=await setupDatabase();const parallel=new Pool({...db.pool.options,max:4});try{
 const a=await member(db,tenantAWriter,'a'),b=await member(db,tenantAWriter,'b'),c=await customer(db,a,'c'),one=row('x',c.id),chunks=[[one]];
 const out=await Promise.allSettled([bulkImportPlannedProperties(parallel,a,request(chunks,0)),bulkImportMapped(parallel,b,{kind:'properties',fileSha256,chunkIndex:0,rows:[one]})]);
 assert.equal(out.filter(x=>x.status==='fulfilled').length,1);assert.equal((out.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.code,'IDEMPOTENCY_CONFLICT');assert.equal(await count(db,a,'property'),1);
 }finally{await parallel.end();await db.close();}});

test('replay rechecks current customer authority and target relationship; tenants remain isolated',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),b=await member(db,tenantBWriter,'b'),c=await customer(db,a,'c'),other=await customer(db,a,'other'),bc=await customer(db,b,'bc'),chunks=[[row('x',c.id)]],input=request(chunks,0);
 const created=await bulkImportPlannedProperties(db.pool,a,input);assert.equal((await bulkImportPlannedProperties(db.pool,b,request([[row('x',bc.id)]],0))).replayed,false);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'customers:read') WHERE id=$1",[a.subject]);await assert.rejects(bulkImportPlannedProperties(db.pool,a,input),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'customers:read') WHERE id=$1",[a.subject]);
 await withScope(db.owner,a,cx=>cx.query('UPDATE roof_ops.customer SET disabled_at=clock_timestamp() WHERE id=$1',[c.id]));await assert.rejects(bulkImportPlannedProperties(db.pool,a,input),{code:'FORBIDDEN'});
 await withScope(db.owner,a,cx=>cx.query('UPDATE roof_ops.customer SET disabled_at=NULL WHERE id=$1',[c.id]));
 await withScope(db.owner,a,cx=>cx.query('UPDATE roof_ops.property SET customer_id=$2 WHERE id=$1',[created.mappings[0]!.destinationId,other.id]));await assert.rejects(bulkImportPlannedProperties(db.pool,a,input),{code:'FORBIDDEN'});
 }finally{await db.close();}});

test('HTTP requires authentication and rejects malformed manifest, extra fields and query parameters',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,'a'),c=await customer(db,a,'c'),input=request([[row('x',c.id)]],0);
 app=createApp({pool:db.pool,authenticate:async authorization=>{if(!authorization)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-planned-properties',payload:input})).statusCode,401);
 const headers={authorization:'Bearer test'};for(const bad of [{...input,manifest:[]},{...input,manifest:[{count:1,digest:'bad'}]},{...input,extra:true},{...input,chunkIndex:1}])assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-planned-properties',headers,payload:bad})).statusCode,400);
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-planned-properties?unexpected=1',headers,payload:input})).statusCode,400);assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-planned-properties',headers,payload:input})).statusCode,200);
 }finally{await app?.close();await db.close();}});
