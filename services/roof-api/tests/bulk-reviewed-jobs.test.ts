import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {bulkImport,bulkImportMapped,bulkImportReviewedJobs} from '../src/bulk-import/service.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

const sha='f'.repeat(64);
async function member(db:any,base:any,name:string){const branches=base===tenantAWriter?[branchAId]:base.branchIds;const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://reviewed-jobs.invalid',subject:name,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Isolated reviewed job import'});return {...base,subject:m.id,branchIds:branches,grants};}
async function parents(db:any,ctx:any,key:string){const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:key+'c',payload:{displayName:'Synthetic '+key}})).result.record;const property=(await createRecord(db.pool,ctx,{kind:'properties',key:key+'p',payload:{customerId:customer.id,addressLine1:'1 Test Road',city:'Austin',stateCode:'TX',postalCode:'00123'}})).result.record;return {customer,property};}
const job=(ctx:any,p:any,number='1')=>({branchId:ctx.branchIds[0],customerId:p.customer.id,propertyId:p.property.id,number,name:'Synthetic roof'});
const count=async(db:any,ctx:any,table:string)=>withScope(db.pool,ctx,async c=>Number((await c.query(`SELECT count(*) AS n FROM roof_ops.${table}`)).rows[0].n));

test('one atomic reviewed job import preserves source IDs and cross-member replay',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),b=await member(db,tenantAWriter,'b'),p=await parents(db,a,'p');
 const input={fileSha256:sha,rows:[{sourceId:' 001 ',record:job(a,p)},{sourceId:'002',record:job(a,p,'2')}]};
 const first=await bulkImportReviewedJobs(db.pool,a,input);assert.equal(first.replayed,false);assert.deepEqual(first.mappings.map(x=>x.sourceId),[' 001 ','002']);
 const again=await bulkImportReviewedJobs(db.pool,b,input);assert.equal(again.replayed,true);assert.deepEqual(again.mappings,first.mappings);assert.equal(await count(db,a,'job'),2);
 await assert.rejects(bulkImportReviewedJobs(db.pool,a,{...input,rows:[{...input.rows[0],record:{...job(a,p),name:'Changed'}}]}),{code:'IDEMPOTENCY_CONFLICT'});
 }finally{await db.close();}});

test('wrong parent or branch rolls back all jobs and marker; invalid source IDs, size and non-draft states fail',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),p=await parents(db,a,'p'),other=await parents(db,a,'other'),one={sourceId:'one',record:job(a,p)};
 await assert.rejects(bulkImportReviewedJobs(db.pool,a,{fileSha256:sha,rows:[one,{sourceId:'two',record:{...job(a,p,'2'),propertyId:other.property.id}}]}),{code:'INVALID_RELATIONSHIP'});assert.equal(await count(db,a,'job'),0);
 await assert.rejects(bulkImportReviewedJobs(db.pool,a,{fileSha256:sha,rows:[{...one,record:{...one.record,branchId:branchA2Id}}]}),{code:'FORBIDDEN'});
 await assert.rejects(bulkImportReviewedJobs(db.pool,a,{fileSha256:sha,rows:[one,one]}),{code:'INVALID_REQUEST'});
 await assert.rejects(bulkImportReviewedJobs(db.pool,a,{fileSha256:sha,rows:Array.from({length:101},(_,i)=>({...one,sourceId:String(i)}))}),{code:'INVALID_REQUEST'});
 for(const state of ['ready','archived'])await assert.rejects(bulkImportReviewedJobs(db.pool,a,{fileSha256:sha,rows:[{...one,record:{...one.record,state}}]}),{code:'INVALID_REQUEST'});
 assert.equal((await bulkImportReviewedJobs(db.pool,a,{fileSha256:sha,rows:[one]})).accepted,1);
 }finally{await db.close();}});

test('reviewed marker excludes both legacy job modes in both directions, including later chunks',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),p=await parents(db,a,'p'),row=job(a,p),reviewed={fileSha256:sha,rows:[{sourceId:'one',record:row}]};await bulkImportReviewedJobs(db.pool,a,reviewed);
 for(const chunkIndex of [0,9]){await assert.rejects(bulkImport(db.pool,a,{kind:'jobs',fileSha256:sha,chunkIndex,rows:[row]}),{code:'IDEMPOTENCY_CONFLICT'});await assert.rejects(bulkImportMapped(db.pool,a,{kind:'jobs',fileSha256:sha,chunkIndex,rows:[{sourceId:'one',record:row}]}),{code:'IDEMPOTENCY_CONFLICT'});}
 for(const [digest,mapped] of [['d'.repeat(64),false],['e'.repeat(64),true]] as const){const common={kind:'jobs',fileSha256:digest,chunkIndex:7};const legacy=job(a,p,mapped?'3':'2');if(mapped)await bulkImportMapped(db.pool,a,{...common,rows:[{sourceId:'one',record:legacy}]});else await bulkImport(db.pool,a,{...common,rows:[legacy]});await assert.rejects(bulkImportReviewedJobs(db.pool,a,{...reviewed,fileSha256:digest}),{code:'IDEMPOTENCY_CONFLICT'});}
 assert.equal(await count(db,a,'job'),3);
 }finally{await db.close();}});

test('concurrent reviewed and mapped requests for the same job file serialize',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),b=await member(db,tenantAWriter,'b'),p=await parents(db,a,'p'),row=job(a,p);
 const out=await Promise.allSettled([bulkImportReviewedJobs(db.pool,a,{fileSha256:sha,rows:[{sourceId:'one',record:row}]}),bulkImportMapped(db.pool,b,{kind:'jobs',fileSha256:sha,chunkIndex:0,rows:[{sourceId:'one',record:row}]})]);
 assert.equal(out.filter(x=>x.status==='fulfilled').length,1);assert.equal(out.filter(x=>x.status==='rejected').length,1);assert.equal((out.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.code,'IDEMPOTENCY_CONFLICT');assert.equal(await count(db,a,'job'),1);
 }finally{await db.close();}});

test('replay denies revoked grants, disabled customer, archived or moved job and changed property',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),p=await parents(db,a,'p'),other=await parents(db,a,'other'),input={fileSha256:sha,rows:[{sourceId:'one',record:job(a,p)}]},created=await bulkImportReviewedJobs(db.pool,a,input),id=created.mappings[0]!.destinationId;
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'properties:read') WHERE id=$1",[a.subject]);await assert.rejects(bulkImportReviewedJobs(db.pool,a,input),{code:'FORBIDDEN'});await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'properties:read') WHERE id=$1",[a.subject]);
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.customer SET disabled_at=clock_timestamp() WHERE id=$1',[p.customer.id]));await assert.rejects(bulkImportReviewedJobs(db.pool,a,input),{code:'FORBIDDEN'});await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.customer SET disabled_at=NULL WHERE id=$1',[p.customer.id]));
 await withScope(db.owner,a,c=>c.query("UPDATE roof_ops.job SET state='archived' WHERE id=$1",[id]));await assert.rejects(bulkImportReviewedJobs(db.pool,a,input),{code:'FORBIDDEN'});await withScope(db.owner,a,c=>c.query("UPDATE roof_ops.job SET state='draft' WHERE id=$1",[id]));
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.job SET branch_id=$2 WHERE id=$1',[id,branchA2Id]));await assert.rejects(bulkImportReviewedJobs(db.pool,a,input),{code:'FORBIDDEN'});await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.job SET branch_id=$2 WHERE id=$1',[id,branchAId]));
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.job SET customer_id=$2,property_id=$3 WHERE id=$1',[id,other.customer.id,other.property.id]));await assert.rejects(bulkImportReviewedJobs(db.pool,a,input),{code:'FORBIDDEN'});
 }finally{await db.close();}});

test('same file is tenant-isolated and HTTP route requires authentication',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,'a'),b=await member(db,tenantBWriter,'b'),pa=await parents(db,a,'pa'),pb=await parents(db,b,'pb');
 const ia={fileSha256:sha,rows:[{sourceId:'one',record:job(a,pa)}]},ib={fileSha256:sha,rows:[{sourceId:'one',record:job(b,pb)}]};await bulkImportReviewedJobs(db.pool,a,ia);assert.equal((await bulkImportReviewedJobs(db.pool,b,ib)).replayed,false);assert.equal(await count(db,a,'job'),1);assert.equal(await count(db,b,'job'),1);
 app=createApp({pool:db.pool,authenticate:async authorization=>{if(!authorization)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-reviewed-jobs',payload:ia})).statusCode,401);
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-reviewed-jobs?unexpected=1',headers:{authorization:'Bearer test'},payload:ia})).statusCode,400);
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-reviewed-jobs',headers:{authorization:'Bearer test'},payload:ia})).statusCode,200);
 }finally{await app?.close();await db.close();}});
