import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {bulkImport,bulkImportMapped} from '../src/bulk-import/service.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

const sha='b'.repeat(64);
async function member(db:any,base:any,branches:string[],subject:string){const grants=[...operatingGrants];const m=await provisionMembership(db.owner,{issuer:'https://bulk-mapped.invalid',subject,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Synthetic mapped import'});return {...base,subject:m.id,branchIds:branches,grants};}
const count=async(db:any,ctx:any,table:string)=>withScope(db.pool,ctx,async c=>Number((await c.query(`SELECT count(*) AS n FROM roof_ops.${table}`)).rows[0].n));
const input=(chunkIndex=0,sourceId=' 001 ')=>( {kind:'customers',fileSha256:sha,chunkIndex,rows:[{sourceId,record:{displayName:'Mapped synthetic'}}]} );

test('mapping is atomic, exact, scoped and replayed across current authorized members',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a'),b=await member(db,tenantAWriter,[branchAId],'b');
 const first=await bulkImportMapped(db.pool,a,input());assert.equal(first.replayed,false);assert.equal(first.mappings?.[0]?.sourceId,' 001 ');assert.match(first.mappings![0]!.destinationId,/^[a-f0-9-]{36}$/);
 const replay=await bulkImportMapped(db.pool,b,input());assert.equal(replay.replayed,true);assert.deepEqual(replay.mappings,first.mappings);assert.equal(await count(db,a,'customer'),1);assert.equal(await count(db,a,'audit_event'),1);
 await assert.rejects(bulkImportMapped(db.pool,b,{...input(),rows:[{sourceId:'001',record:{displayName:'Mapped synthetic'}}]}),{code:'IDEMPOTENCY_CONFLICT'});
 const other=await member(db,tenantBWriter,tenantBWriter.branchIds as string[],'other');assert.notEqual((await bulkImportMapped(db.pool,other,input())).mappings![0]!.destinationId,first.mappings![0]!.destinationId);
 }finally{await db.close();}});

test('mapped duplicate source IDs are rejected across chunks, including concurrent submissions',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a'),b=await member(db,tenantAWriter,[branchAId],'b');
 const result=await Promise.allSettled([bulkImportMapped(db.pool,a,input(0,'same')),bulkImportMapped(db.pool,b,input(1,'same'))]);
 assert.equal(result.filter(x=>x.status==='fulfilled').length,1);assert.equal((result.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.code,'IDEMPOTENCY_CONFLICT');assert.equal(await count(db,a,'customer'),1);
 assert.equal((await bulkImportMapped(db.pool,a,input(2,'Same'))).accepted,1);
 }finally{await db.close();}});

test('legacy and mapped modes cannot mix within one file; legacy replay remains count-only',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a');const v1={kind:'customers',fileSha256:sha,chunkIndex:0,rows:[{displayName:'Old import'}]};
 assert.equal((await bulkImport(db.pool,a,v1)).replayed,false);assert.equal((await bulkImport(db.pool,a,v1)).replayed,true);
 await assert.rejects(bulkImportMapped(db.pool,a,input(0)),{code:'IDEMPOTENCY_CONFLICT'});await assert.rejects(bulkImportMapped(db.pool,a,input(1)),{code:'IDEMPOTENCY_CONFLICT'});
 const other={...input(0),fileSha256:'c'.repeat(64)};assert.equal((await bulkImportMapped(db.pool,a,other)).accepted,1);
 await assert.rejects(bulkImport(db.pool,a,{...v1,fileSha256:'c'.repeat(64),chunkIndex:1}),{code:'IDEMPOTENCY_CONFLICT'});assert.equal(await count(db,a,'customer'),2);
 }finally{await db.close();}});

test('concurrent legacy and mapped modes for different chunks cannot bypass file mode exclusion',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a'),b=await member(db,tenantAWriter,[branchAId],'b');
 const old={kind:'customers',fileSha256:sha,chunkIndex:1,rows:[{displayName:'Old'}]};
 const result=await Promise.allSettled([bulkImport(db.pool,a,old),bulkImportMapped(db.pool,b,input(0,'external-id'))]);
 assert.equal(result.filter(x=>x.status==='fulfilled').length,1);assert.equal((result.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.code,'IDEMPOTENCY_CONFLICT');assert.equal(await count(db,a,'customer'),1);
 }finally{await db.close();}});

test('mapping receipt and audit roll back with any invalid relationship',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a');const customer=(await createRecord(db.pool,a,{kind:'customers',key:'seed',payload:{displayName:'Seed'}})).result.record;
 const row=(id:string,sourceId:string)=>({sourceId,record:{customerId:id,addressLine1:'1 Road',city:'Austin',stateCode:'TX',postalCode:'00123'}});
 const payload={kind:'properties',fileSha256:sha,chunkIndex:0,rows:[row(customer.id,'p1'),row('00000000-0000-4000-8000-000000000099','p2')]};
 await assert.rejects(bulkImportMapped(db.pool,a,payload),{code:'INVALID_RELATIONSHIP'});assert.equal(await count(db,a,'property'),0);assert.equal(await count(db,a,'audit_event'),1);assert.equal(await count(db,a,'command_receipt'),1);
 assert.equal((await bulkImportMapped(db.pool,a,{...payload,rows:[row(customer.id,'p1')]})).accepted,1);
 }finally{await db.close();}});

test('replay does not reveal IDs after customer disabling or grant revocation',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a');const first=await bulkImportMapped(db.pool,a,input());const id=first.mappings![0]!.destinationId;
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.customer SET disabled_at=clock_timestamp() WHERE id=$1',[id]));await assert.rejects(bulkImportMapped(db.pool,a,input()),{code:'FORBIDDEN'});
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.customer SET disabled_at=NULL WHERE id=$1',[id]));await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'customers:read') WHERE id=$1",[a.subject]);await assert.rejects(bulkImportMapped(db.pool,a,input()),{code:'FORBIDDEN'});
 }finally{await db.close();}});

test('replay fails closed when a mapped property is deleted',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a');const customer=(await createRecord(db.pool,a,{kind:'customers',key:'seed',payload:{displayName:'Seed'}})).result.record;
 const payload={kind:'properties',fileSha256:sha,chunkIndex:0,rows:[{sourceId:'p1',record:{customerId:customer.id,addressLine1:'1 Road',city:'Austin',stateCode:'TX',postalCode:'00123'}}]};
 const id=(await bulkImportMapped(db.pool,a,payload)).mappings![0]!.destinationId;
 await withScope(db.owner,a,c=>c.query('DELETE FROM roof_ops.property WHERE id=$1',[id]));await assert.rejects(bulkImportMapped(db.pool,a,payload),{code:'FORBIDDEN'});
 }finally{await db.close();}});

test('job mapping replay denies an inaccessible transferred or archived target',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId,branchA2Id],'a'),b=await member(db,tenantAWriter,[branchAId],'b');
 const customer=(await createRecord(db.pool,a,{kind:'customers',key:'c',payload:{displayName:'Owner'}})).result.record;
 const property=(await createRecord(db.pool,a,{kind:'properties',key:'p',payload:{customerId:customer.id,addressLine1:'1 Road',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const payload={kind:'jobs',fileSha256:sha,chunkIndex:0,rows:[{sourceId:'job-001',record:{branchId:branchAId,customerId:customer.id,propertyId:property.id,number:'J1',name:'Roof'}}]};
 const id=(await bulkImportMapped(db.pool,a,payload)).mappings![0]!.destinationId;
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.job SET branch_id=$2 WHERE id=$1',[id,branchA2Id]));await assert.rejects(bulkImportMapped(db.pool,b,payload),{code:'FORBIDDEN'});
 assert.equal((await bulkImportMapped(db.pool,a,payload)).replayed,true);
 await withScope(db.owner,a,c=>c.query("UPDATE roof_ops.job SET state='archived' WHERE id=$1",[id]));await assert.rejects(bulkImportMapped(db.pool,a,payload),{code:'FORBIDDEN'});
 }finally{await db.close();}});

test('HTTP mapped endpoint enforces auth, strict shapes, ID bounds and chunk limits',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,[branchAId],'a');app=createApp({pool:db.pool,authenticate:async authorization=>{if(!authorization)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-mapped',payload:input()})).statusCode,401);const headers={authorization:'Bearer test'};
 for(const bad of [{...input(),chunkIndex:10000},{...input(),rows:[{sourceId:'',record:{displayName:'x'}}]},{...input(),rows:[{sourceId:'x'.repeat(513),record:{displayName:'x'}}]},{...input(),rows:[{sourceId:'x',record:{displayName:'x'}},{sourceId:'x',record:{displayName:'y'}}]},{...input(),rows:[{sourceId:'x',record:{displayName:'x'},extra:1}]}])assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-mapped',headers,payload:bad})).statusCode,400);
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-mapped?x=1',headers,payload:input()})).statusCode,400);assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-mapped',headers,payload:input()})).statusCode,200);
 }finally{await app?.close();await db.close();}});
