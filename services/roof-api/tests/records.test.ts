import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';
import {insertRecord,getRecord,listRecords,updateRecord} from '../src/records/repository.js';
import {databaseEnvironment} from '../src/config.js';

test('canonical relationships, branch visibility, stale edits and restart persistence',async()=>{
  const db=await setupDatabase();
  try{
    const customer=await withScope(db.pool,tenantAWriter,c=>insertRecord(c,tenantAWriter,'customers',{displayName:'Synthetic Texas customer'}));
    const other=await withScope(db.pool,tenantAWriter,c=>insertRecord(c,tenantAWriter,'customers',{displayName:'Another customer'}));
    const property=await withScope(db.pool,tenantAWriter,c=>insertRecord(c,tenantAWriter,'properties',{customerId:customer.id,addressLine1:'1 Synthetic Lane',city:'Austin',stateCode:'TX',postalCode:'00750'}));
    const payload={branchId:branchAId,customerId:customer.id,propertyId:property.id,number:'TX-TEST-1',name:'Synthetic roof'};
    await assert.rejects(withScope(db.pool,tenantAWriter,c=>insertRecord(c,tenantAWriter,'jobs',{...payload,customerId:other.id})),e=>(e as {code:string}).code==='INVALID_RELATIONSHIP');
    await assert.rejects(withScope(db.pool,tenantBWriter,c=>insertRecord(c,tenantBWriter,'properties',{customerId:customer.id,addressLine1:'No',city:'No',stateCode:'TX',postalCode:'00000'})));
    const job=await withScope(db.pool,tenantAWriter,c=>insertRecord(c,tenantAWriter,'jobs',payload));
    await assert.rejects(withScope(db.pool,tenantAWriter,c=>insertRecord(c,tenantAWriter,'jobs',payload)),e=>(e as {code:string}).code==='DUPLICATE_RECORD');
    assert.equal(property.postalCode,'00750');
    await assert.rejects(withScope(db.pool,tenantBWriter,c=>getRecord(c,tenantBWriter,'jobs',job.id)),e=>(e as {status:number}).status===404);
    const otherBranch={...tenantAWriter,branchIds:[branchA2Id]};
    assert.equal((await withScope(db.pool,otherBranch,c=>listRecords(c,otherBranch,'jobs',{}))).records.length,0);
    await assert.rejects(withScope(db.pool,otherBranch,c=>getRecord(c,otherBranch,'jobs',job.id)),e=>(e as {status:number}).status===404);
    const edited=await withScope(db.pool,tenantAWriter,c=>updateRecord(c,tenantAWriter,'jobs',job.id,1,{name:'Updated roof'}));
    assert.equal(edited.revision,2);
    await assert.rejects(withScope(db.pool,tenantAWriter,c=>updateRecord(c,tenantAWriter,'jobs',job.id,1,{name:'Stale'})),e=>(e as {code:string}).code==='REVISION_CONFLICT');
    await withScope(db.owner,tenantAWriter,c=>c.query('UPDATE roof_ops.customer SET disabled_at=clock_timestamp() WHERE id=$1',[customer.id]));
    await assert.rejects(withScope(db.pool,tenantAWriter,c=>insertRecord(c,tenantAWriter,'properties',{customerId:customer.id,addressLine1:'No',city:'No',stateCode:'TX',postalCode:'00000'})),e=>(e as {code:string}).code==='INVALID_RELATIONSHIP');
    const restarted=new Pool({connectionString:databaseEnvironment().databaseUrl});
    try{assert.equal((await withScope(restarted,tenantAWriter,c=>getRecord(c,tenantAWriter,'jobs',job.id))).name,'Updated roof');}finally{await restarted.end();}
    const page=await withScope(db.pool,tenantAWriter,c=>listRecords(c,tenantAWriter,'customers',{limit:1}));
    assert.equal(page.records.length,1);assert.ok(page.nextCursor);
    const next=await withScope(db.pool,tenantAWriter,c=>listRecords(c,tenantAWriter,'customers',{limit:1,afterId:page.nextCursor!}));
    assert.equal(next.records.length,1);assert.notEqual(page.records[0]?.id,next.records[0]?.id);
    await assert.rejects(withScope(db.pool,tenantAWriter,c=>listRecords(c,tenantAWriter,'customers',{limit:101})));
    await assert.rejects(withScope(db.pool,tenantAWriter,c=>getRecord(c,tenantAWriter,'customers',randomUUID())),e=>(e as {status:number}).status===404);
  }finally{await db.close();}
});
