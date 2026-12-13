import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {createRecord} from '../src/commands/receipt.js';
import {reviewBulkRelationships} from '../src/bulk-import/relationship-review.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {ApiError} from '../src/domain/errors.js';

async function member(db:any,base:any,branches:string[],subject:string){
 const grants=[...operatingGrants],m=await provisionMembership(db.owner,{issuer:'https://relationship-review.invalid',subject,tenantId:base.tenantId,entityId:base.entityId,branchIds:branches,grants,operator:'test',reason:'Synthetic relationship review'});
 return {...base,subject:m.id,branchIds:branches,grants};
}
const unknown='00000000-0000-4000-8000-000000000099';

test('scoped relationship review observes existing active relationships without creating records or leaking foreign references',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId],'a'),b=await member(db,tenantBWriter,[...tenantBWriter.branchIds],'b');
 const c=(await createRecord(db.pool,a,{kind:'customers',key:'customer',payload:{displayName:'Synthetic'}})).result.record;
 const other=(await createRecord(db.pool,a,{kind:'customers',key:'customer2',payload:{displayName:'Other'}})).result.record;
 const foreign=(await createRecord(db.pool,b,{kind:'customers',key:'foreign',payload:{displayName:'Foreign'}})).result.record;
 const p=(await createRecord(db.pool,a,{kind:'properties',key:'property',payload:{customerId:c.id,addressLine1:'1 Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const counts=async()=>withScope(db.pool,a,async tx=>(await tx.query('SELECT (SELECT count(*)::int FROM roof_ops.job) AS jobs,(SELECT count(*)::int FROM roof_ops.property) AS properties,(SELECT count(*)::int FROM roof_ops.command_receipt) AS receipts,(SELECT count(*)::int FROM roof_ops.audit_event) AS audit')).rows[0]);
 const before=await counts();
 const properties=await reviewBulkRelationships(db.pool,a,{kind:'properties',rows:[{customerId:c.id},{customerId:unknown},{customerId:foreign.id},{customerId:c.id}]});
 assert.deepEqual(properties.results,[{index:0,status:'ready'},{index:1,status:'unavailable'},{index:2,status:'unavailable'},{index:3,status:'ready'}]);
 const jobs=await reviewBulkRelationships(db.pool,a,{kind:'jobs',rows:[{branchId:branchAId,customerId:c.id,propertyId:p.id},{branchId:branchAId,customerId:other.id,propertyId:p.id},{branchId:branchA2Id,customerId:c.id,propertyId:p.id},{branchId:branchAId,customerId:unknown,propertyId:p.id}]});
 assert.deepEqual(jobs.results,[{index:0,status:'ready'},{index:1,status:'unavailable'},{index:2,status:'unavailable'},{index:3,status:'unavailable'}]);
 assert.deepEqual(await counts(),before);
 await withScope(db.owner,a,tx=>tx.query('UPDATE roof_ops.customer SET disabled_at=clock_timestamp() WHERE id=$1',[c.id]));
 assert.equal((await reviewBulkRelationships(db.pool,a,{kind:'properties',rows:[{customerId:c.id}]})).results[0]?.status,'unavailable');
 }finally{await db.close();}});

test('review denies removed grants, changed assignments, disabled branches and missing relationship-read permission',async()=>{const db=await setupDatabase();try{
 const a=await member(db,tenantAWriter,[branchAId,branchA2Id],'permissions');
 const c=(await createRecord(db.pool,a,{kind:'customers',key:'multi-customer',payload:{displayName:'Synthetic'}})).result.record;
 const p=(await createRecord(db.pool,a,{kind:'properties',key:'multi-property',payload:{customerId:c.id,addressLine1:'1 Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const many=Array.from({length:500},(_,i)=>({branchId:i%2?branchAId:branchA2Id,customerId:c.id,propertyId:p.id}));
 const multi=await reviewBulkRelationships(db.pool,a,{kind:'jobs',rows:many});assert.equal(multi.results.length,500);assert.ok(multi.results.every((r,i)=>r.index===i&&r.status==='ready'));
 const input={kind:'properties',rows:[{customerId:unknown}]};
 await assert.rejects(reviewBulkRelationships(db.pool,{...a,grants:a.grants.filter((x:string)=>x!=='customers:read')},input),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'properties:create') WHERE id=$1",[a.subject]);
 await assert.rejects(reviewBulkRelationships(db.pool,a,input),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'properties:create') WHERE id=$1",[a.subject]);
 await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2::uuid[] WHERE id=$1',[a.subject,[branchAId]]);
 await assert.rejects(reviewBulkRelationships(db.pool,a,input),{code:'FORBIDDEN'});
 await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2::uuid[] WHERE id=$1',[a.subject,[branchAId,branchA2Id]]);
 await withScope(db.owner,a,tx=>tx.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchA2Id]));
 await assert.rejects(reviewBulkRelationships(db.pool,a,input),{code:'FORBIDDEN'});
 }finally{await withScope(db.owner,tenantAWriter,tx=>tx.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));await db.close();}});

test('HTTP review rejects anonymous access, invalid shapes, oversized rows and query parameters',async()=>{const db=await setupDatabase();let app:ReturnType<typeof createApp>|undefined;try{
 const a=await member(db,tenantAWriter,[branchAId],'http');app=createApp({pool:db.pool,authenticate:async authorization=>{if(!authorization)throw new ApiError('UNAUTHENTICATED',401,'Authentication required');return a;}});
 const input={kind:'properties',rows:[{customerId:unknown}]},headers={authorization:'Bearer test'};
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/review-relationships',payload:input})).statusCode,401);
 for(const payload of [{...input,kind:'customers'},{...input,rows:[]},{...input,rows:[{customerId:'bad'}]},{...input,rows:[{customerId:unknown,sourceId:'private'}]},{...input,rows:Array.from({length:501},()=>({customerId:unknown}))},{...input,extra:true}])assert.equal((await app.inject({method:'POST',url:'/v1/bulk/review-relationships',headers,payload})).statusCode,400);
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/review-relationships?x=1',headers,payload:input})).statusCode,400);
 assert.equal((await app.inject({method:'POST',url:'/v1/bulk/review-relationships',headers,payload:input})).statusCode,200);
 }finally{await app?.close();await db.close();}});
