import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {bulkImport,bulkImportMapped,bulkImportReviewedJobs,bulkImportPlannedJobs} from '../src/bulk-import/service.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

const fileSha256='c'.repeat(64),missing='00000000-0000-4000-8000-000000000099';
async function member(db:any,base:any,name:string){const branches=base===tenantAWriter?[branchAId]:base.branchIds;const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://plan-jobs.invalid',subject:name,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Isolated planned job import'});return {...base,subject:m.id,branchIds:branches,grants};}
async function parents(db:any,ctx:any,key:string){const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:key+'c',payload:{displayName:'Synthetic '+key}})).result.record;const property=(await createRecord(db.pool,ctx,{kind:'properties',key:key+'p',payload:{customerId:customer.id,addressLine1:'1 Test Road',city:'Austin',stateCode:'TX',postalCode:'00123'}})).result.record;return {customer,property};}
const row=(sourceId:string,ctx:any,p:any,number='1')=>({sourceId,record:{branchId:ctx.branchIds[0],customerId:p.customer.id,propertyId:p.property.id,number,name:'Synthetic roof',state:'draft'}});
function request(chunks:ReturnType<typeof row>[][],chunkIndex:number,file=fileSha256){const manifest=chunks.map((rows,index)=>({count:rows.length,digest:createHash('sha256').update(JSON.stringify(['roofus-job-chunk-v1',file,index,rows.map(x=>[x.sourceId,x.record.branchId.toLowerCase(),x.record.customerId.toLowerCase(),x.record.propertyId.toLowerCase(),x.record.number.trim(),x.record.name.trim(),x.record.state])])).digest('hex')}));return {fileSha256:file,manifest,chunkIndex,rows:chunks[chunkIndex]};}
const count=async(db:any,ctx:any,table:string)=>withScope(db.pool,ctx,async c=>Number((await c.query(`SELECT count(*) AS n FROM roof_ops.${table}`)).rows[0].n));

test('ordered job plan binds normalized Unicode rows and replays across authorized members',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),b=await member(db,tenantAWriter,'b'),p=await parents(db,a,'p'),chunks=[[row(' 001 🍀 ',a,p)],[row('002',a,p,'2')]];
 await assert.rejects(bulkImportPlannedJobs(db.pool,a,request(chunks,1)),{code:'IDEMPOTENCY_CONFLICT'});
 const first=await bulkImportPlannedJobs(db.pool,a,request(chunks,0));assert.equal(first.replayed,false);assert.equal(first.mappings[0]!.sourceId,' 001 🍀 ');assert.deepEqual((await bulkImportPlannedJobs(db.pool,b,request(chunks,0))).mappings,first.mappings);
 await assert.rejects(bulkImportPlannedJobs(db.pool,a,{...request(chunks,1),rows:[{...chunks[1]![0],record:{...chunks[1]![0]!.record,name:'Changed'}}]}),{code:'INVALID_REQUEST'});
 await assert.rejects(bulkImportPlannedJobs(db.pool,a,request([[chunks[0]![0]!],[row('002',a,p,'3')]],1)),{code:'IDEMPOTENCY_CONFLICT'});
 assert.equal((await bulkImportPlannedJobs(db.pool,a,request(chunks,1))).replayed,false);assert.equal(await count(db,a,'job'),2);assert.equal(await count(db,a,'audit_event'),4);
 }finally{await db.close();}});

test('bad parent rolls back marker and duplicate later source preserves earlier batch',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),p=await parents(db,a,'p'),bad=row('x',a,p);bad.record.propertyId=missing;
 await assert.rejects(bulkImportPlannedJobs(db.pool,a,request([[bad]],0)),{code:'INVALID_RELATIONSHIP'});assert.equal(await count(db,a,'job'),0);assert.equal(await count(db,a,'command_receipt'),2);
 const chunks=[[row('x',a,p)],[row('x',a,p,'2')]];await bulkImportPlannedJobs(db.pool,a,request(chunks,0));await assert.rejects(bulkImportPlannedJobs(db.pool,a,request(chunks,1)),{code:'IDEMPOTENCY_CONFLICT'});assert.equal(await count(db,a,'job'),1);
 }finally{await db.close();}});

test('each batch requires an assigned active branch and cannot fast-forward job state',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),p=await parents(db,a,'p'),other=row('x',a,p);other.record.branchId=branchA2Id;
 await assert.rejects(bulkImportPlannedJobs(db.pool,a,request([[other]],0)),{code:'FORBIDDEN'});assert.equal(await count(db,a,'job'),0);
 const normal=row('x',a,p);for(const state of ['ready','archived']){const r={...normal,record:{...normal.record,state}};await assert.rejects(bulkImportPlannedJobs(db.pool,a,request([[r]],0)),{code:'INVALID_REQUEST'});}
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchAId]));await assert.rejects(bulkImportPlannedJobs(db.pool,a,request([[normal]],0)),{code:'FORBIDDEN'});assert.equal(await count(db,a,'job'),0);
 }finally{await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchAId]));await db.close();}});

test('legacy, mapped and single-batch job modes conflict in both directions and concurrent race serializes',async()=>{const db=await setupDatabase(),parallel=new Pool({...db.pool.options,max:4});try{
 const a=await member(db,tenantAWriter,'a'),b=await member(db,tenantAWriter,'b'),p=await parents(db,a,'p'),one=row('x',a,p);await bulkImportPlannedJobs(db.pool,a,request([[one]],0));
 for(const index of [0,7]){await assert.rejects(bulkImport(db.pool,a,{kind:'jobs',fileSha256,chunkIndex:index,rows:[one.record]}),{code:'IDEMPOTENCY_CONFLICT'});await assert.rejects(bulkImportMapped(db.pool,a,{kind:'jobs',fileSha256,chunkIndex:index,rows:[one]}),{code:'IDEMPOTENCY_CONFLICT'});}
 await assert.rejects(bulkImportReviewedJobs(db.pool,a,{fileSha256,rows:[one]}),{code:'IDEMPOTENCY_CONFLICT'});
 const old='d'.repeat(64);await bulkImport(db.pool,a,{kind:'jobs',fileSha256:old,chunkIndex:7,rows:[row('old',a,p,'2').record]});await assert.rejects(bulkImportPlannedJobs(db.pool,a,request([[row('old',a,p,'3')]],0,old)),{code:'IDEMPOTENCY_CONFLICT'});
 const other='e'.repeat(64);await bulkImportReviewedJobs(db.pool,a,{fileSha256:other,rows:[row('s',a,p,'4')]});await assert.rejects(bulkImportPlannedJobs(db.pool,a,request([[row('s',a,p,'5')]],0,other)),{code:'IDEMPOTENCY_CONFLICT'});
 const race='f'.repeat(64),r=row('race',a,p,'6'),out=await Promise.allSettled([bulkImportPlannedJobs(parallel,a,request([[r]],0,race)),bulkImportMapped(parallel,b,{kind:'jobs',fileSha256:race,chunkIndex:0,rows:[r]})]);assert.equal(out.filter(x=>x.status==='fulfilled').length,1);assert.equal((out.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.code,'IDEMPOTENCY_CONFLICT');
 }finally{await parallel.end();await db.close();}});

test('replay checks grants, active parent, state and branch/parent identity',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,'a'),p=await parents(db,a,'p'),other=await parents(db,a,'other'),input=request([[row('x',a,p)]],0),created=await bulkImportPlannedJobs(db.pool,a,input),id=created.mappings[0]!.destinationId;
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'properties:read') WHERE id=$1",[a.subject]);await assert.rejects(bulkImportPlannedJobs(db.pool,a,input),{code:'FORBIDDEN'});await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'properties:read') WHERE id=$1",[a.subject]);
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.customer SET disabled_at=clock_timestamp() WHERE id=$1',[p.customer.id]));await assert.rejects(bulkImportPlannedJobs(db.pool,a,input),{code:'FORBIDDEN'});await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.customer SET disabled_at=NULL WHERE id=$1',[p.customer.id]));
 await withScope(db.owner,a,c=>c.query("UPDATE roof_ops.job SET state='archived' WHERE id=$1",[id]));await assert.rejects(bulkImportPlannedJobs(db.pool,a,input),{code:'FORBIDDEN'});await withScope(db.owner,a,c=>c.query("UPDATE roof_ops.job SET state='draft' WHERE id=$1",[id]));
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.job SET branch_id=$2 WHERE id=$1',[id,branchA2Id]));await assert.rejects(bulkImportPlannedJobs(db.pool,a,input),{code:'FORBIDDEN'});await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.job SET branch_id=$2 WHERE id=$1',[id,branchAId]));
 await withScope(db.owner,a,c=>c.query('UPDATE roof_ops.job SET customer_id=$2,property_id=$3 WHERE id=$1',[id,other.customer.id,other.property.id]));await assert.rejects(bulkImportPlannedJobs(db.pool,a,input),{code:'FORBIDDEN'});
 }finally{await db.close();}});

test('tenant isolation and HTTP require valid auth, manifest and no query parameters',async()=>{const db=await setupDatabase();let app:any;try{
 const a=await member(db,tenantAWriter,'a'),b=await member(db,tenantBWriter,'b'),pa=await parents(db,a,'pa'),pb=await parents(db,b,'pb'),ia=request([[row('x',a,pa)]],0),ib=request([[row('x',b,pb)]],0);await bulkImportPlannedJobs(db.pool,a,ia);assert.equal((await bulkImportPlannedJobs(db.pool,b,ib)).replayed,false);assert.equal(await count(db,a,'job'),1);assert.equal(await count(db,b,'job'),1);
 app=createApp({pool:db.pool,authenticate:async authorization=>{if(!authorization)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-planned-jobs',payload:ia})).statusCode,401);const headers={authorization:'Bearer test'};for(const bad of [{...ia,manifest:[]},{...ia,manifest:[{count:1,digest:'bad'}]},{...ia,extra:true},{...ia,chunkIndex:1}])assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-planned-jobs',headers,payload:bad})).statusCode,400);assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-planned-jobs?bad=1',headers,payload:ia})).statusCode,400);assert.equal((await app.inject({method:'POST',url:'/v1/bulk/import-planned-jobs',headers,payload:ia})).statusCode,200);
 }finally{await app?.close();await db.close();}});
