import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {bulkImport,bulkImportMapped,bulkImportReviewedProperties} from '../src/bulk-import/service.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

const sha='c'.repeat(64);
async function member(db:any,base:any,name:string){const branches=base===tenantAWriter?[branchAId]:base.branchIds;const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://reviewed.invalid',subject:name,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Isolated reviewed import'});return {...base,subject:m.id,branchIds:branches,grants};}
async function customer(db:any,ctx:any,key:string){return (await createRecord(db.pool,ctx,{kind:'customers',key,payload:{displayName:'Synthetic '+key}})).result.record;}
const property=(customerId:string,addressLine1='1 Test Road')=>({customerId,addressLine1,city:'Austin',stateCode:'TX',postalCode:'00123'});
const count=async(db:any,ctx:any,table:string)=>withScope(db.pool,ctx,async c=>Number((await c.query(`SELECT count(*) AS n FROM roof_ops.${table}`)).rows[0].n));

test('one atomic reviewed property import preserves exact IDs and cross-member replay',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),b=await member(db,tenantAWriter,'b'),c=await customer(db,a,'c');
 const input={fileSha256:sha,rows:[{sourceId:' 001 ',record:property(c.id)},{sourceId:'002',record:property(c.id,'2 Test Road')}]};
 const first=await bulkImportReviewedProperties(db.pool,a,input);assert.equal(first.replayed,false);assert.deepEqual(first.mappings.map(x=>x.sourceId),[' 001 ','002']);
 const again=await bulkImportReviewedProperties(db.pool,b,input);assert.equal(again.replayed,true);assert.deepEqual(again.mappings,first.mappings);
 assert.equal(await count(db,a,'property'),2);assert.equal(await count(db,a,'audit_event'),3);
 await assert.rejects(bulkImportReviewedProperties(db.pool,a,{...input,rows:[{...input.rows[0],record:property(c.id,'Changed')}]}),{code:'IDEMPOTENCY_CONFLICT'});
 }finally{await db.close();}});

test('invalid parent rolls back every property, audit and file marker; duplicate and oversized input fail',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),c=await customer(db,a,'c');const one={sourceId:'one',record:property(c.id)};
 await assert.rejects(bulkImportReviewedProperties(db.pool,a,{fileSha256:sha,rows:[one,{sourceId:'two',record:property('00000000-0000-4000-8000-000000000099')}]}),{code:'INVALID_RELATIONSHIP'});
 assert.equal(await count(db,a,'property'),0);assert.equal(await count(db,a,'audit_event'),1);assert.equal(await count(db,a,'command_receipt'),1);
 await assert.rejects(bulkImportReviewedProperties(db.pool,a,{fileSha256:sha,rows:[one,one]}),{code:'INVALID_REQUEST'});
 await assert.rejects(bulkImportReviewedProperties(db.pool,a,{fileSha256:sha,rows:Array.from({length:101},(_,i)=>({...one,sourceId:String(i)}))}),{code:'INVALID_REQUEST'});
 assert.equal((await bulkImportReviewedProperties(db.pool,a,{fileSha256:sha,rows:[one]})).accepted,1);
 }finally{await db.close();}});

test('file-wide marker rejects legacy and mapped modes in both directions, including later chunks',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),c=await customer(db,a,'c'),row=property(c.id),reviewed={fileSha256:sha,rows:[{sourceId:'one',record:row}]};
 await bulkImportReviewedProperties(db.pool,a,reviewed);
 for(const chunkIndex of [0,9]){await assert.rejects(bulkImport(db.pool,a,{kind:'properties',fileSha256:sha,chunkIndex,rows:[row]}),{code:'IDEMPOTENCY_CONFLICT'});await assert.rejects(bulkImportMapped(db.pool,a,{kind:'properties',fileSha256:sha,chunkIndex,rows:[{sourceId:'one',record:row}]}),{code:'IDEMPOTENCY_CONFLICT'});}
 for(const [digest,mapped] of [['d'.repeat(64),false],['e'.repeat(64),true]] as const){const common={kind:'properties',fileSha256:digest,chunkIndex:7};if(mapped)await bulkImportMapped(db.pool,a,{...common,rows:[{sourceId:'one',record:row}]});else await bulkImport(db.pool,a,{...common,rows:[row]});await assert.rejects(bulkImportReviewedProperties(db.pool,a,{...reviewed,fileSha256:digest}),{code:'IDEMPOTENCY_CONFLICT'});}
 assert.equal(await count(db,a,'property'),3);
 }finally{await db.close();}});

test('concurrent same-file reviewed and legacy requests cannot both create records',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),b=await member(db,tenantAWriter,'b'),c=await customer(db,a,'c'),row=property(c.id);
 const out=await Promise.allSettled([bulkImportReviewedProperties(db.pool,a,{fileSha256:sha,rows:[{sourceId:'one',record:row}]}),bulkImportMapped(db.pool,b,{kind:'properties',fileSha256:sha,chunkIndex:0,rows:[{sourceId:'one',record:row}]})]);
 assert.equal(out.filter(x=>x.status==='fulfilled').length,1);assert.equal(out.filter(x=>x.status==='rejected').length,1);assert.equal((out.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.code,'IDEMPOTENCY_CONFLICT');assert.equal(await count(db,a,'property'),1);
 }finally{await db.close();}});

test('replay denies changed authority, disabled parent and changed property relationship',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),c=await customer(db,a,'c'),other=await customer(db,a,'other'),input={fileSha256:sha,rows:[{sourceId:'one',record:property(c.id)}]};
 const created=await bulkImportReviewedProperties(db.pool,a,input);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'customers:read') WHERE id=$1",[a.subject]);await assert.rejects(bulkImportReviewedProperties(db.pool,a,input),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'customers:read') WHERE id=$1",[a.subject]);
 await withScope(db.owner,a,cx=>cx.query('UPDATE roof_ops.customer SET disabled_at=clock_timestamp() WHERE id=$1',[c.id]));await assert.rejects(bulkImportReviewedProperties(db.pool,a,input),{code:'FORBIDDEN'});
 await withScope(db.owner,a,cx=>cx.query('UPDATE roof_ops.customer SET disabled_at=NULL WHERE id=$1',[c.id]));
 await withScope(db.owner,a,cx=>cx.query('UPDATE roof_ops.property SET customer_id=$2 WHERE id=$1',[created.mappings[0]!.destinationId,other.id]));await assert.rejects(bulkImportReviewedProperties(db.pool,a,input),{code:'FORBIDDEN'});
 }finally{await db.close();}});

test('same file remains isolated by tenant and reviewed HTTP route requires authentication',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,'a'),b=await member(db,tenantBWriter,'b'),ca=await customer(db,a,'ca'),cb=await customer(db,b,'cb');
 const ia={fileSha256:sha,rows:[{sourceId:'one',record:property(ca.id)}]},ib={fileSha256:sha,rows:[{sourceId:'one',record:property(cb.id)}]};
 await bulkImportReviewedProperties(db.pool,a,ia);assert.equal((await bulkImportReviewedProperties(db.pool,b,ib)).replayed,false);assert.equal(await count(db,a,'property'),1);assert.equal(await count(db,b,'property'),1);
 app=createApp({pool:db.pool,authenticate:async authorization=>{if(!authorization)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-reviewed-properties',payload:ia})).statusCode,401);
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-reviewed-properties?unexpected=1',headers:{authorization:'Bearer test'},payload:ia})).statusCode,400);
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-reviewed-properties',headers:{authorization:'Bearer test'},payload:ia})).statusCode,200);
 }finally{await app?.close();await db.close();}});
