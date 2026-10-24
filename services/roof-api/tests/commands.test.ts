import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase,countScopedRows} from './helpers/database.js';
import {tenantAWriter,tenantAReader,branchAId,branchA2Id} from './helpers/principals.js';
import {appendAudit} from '../src/audit/append.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
test('concurrent idempotency, changed payload, revoked grant and atomic audit',async()=>{
  const db=await setupDatabase();
  try{
    const request={kind:'customers' as const,key:'synthetic-same-command',payload:{displayName:'Synthetic A'}};
    // A pool larger than one is required to exercise genuinely competing transactions.
    const {Pool}=await import('pg'); const {databaseEnvironment}=await import('../src/config.js');
    const concurrentPool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
    let first;
    try{
      const results=await Promise.all(Array.from({length:8},()=>createRecord(concurrentPool,tenantAWriter,request)));
      first=results[0]!;for(const r of results)assert.deepEqual(r.result,first.result);
      assert.equal(results.filter(r=>!r.replayed).length,1);
    }finally{await concurrentPool.end();}
    assert.equal(await countScopedRows(db.pool,'customer',tenantAWriter),1);
    assert.equal(await countScopedRows(db.pool,'command_receipt',tenantAWriter),1);
    assert.equal(await countScopedRows(db.pool,'audit_event',tenantAWriter),1);
    await assert.rejects(createRecord(db.pool,tenantAWriter,{...request,payload:{displayName:'Changed'}}),e=>(e as {code:string}).code==='IDEMPOTENCY_CONFLICT');
    await assert.rejects(createRecord(db.pool,tenantAReader,request),e=>(e as {status:number}).status===403);
    await assert.rejects(createRecord(db.pool,tenantAWriter,{...request,key:'audit-failure'},{audit:async()=>{throw Error('Injected audit failure');}}),/temporarily unavailable/);
    assert.equal(await countScopedRows(db.pool,'customer',tenantAWriter),1);
    assert.equal(await countScopedRows(db.pool,'command_receipt',tenantAWriter),1);
    const edited=await editRecord(db.pool,tenantAWriter,{kind:'customers',id:first.result.record.id,expectedRevision:1,payload:{displayName:'Edited'}});
    assert.equal(edited.record.revision,2);
    await assert.rejects(editRecord(db.pool,tenantAWriter,{kind:'customers',id:first.result.record.id,expectedRevision:1,payload:{displayName:'Stale'}}),e=>(e as {code:string}).code==='REVISION_CONFLICT');
    assert.equal(await countScopedRows(db.pool,'audit_event',tenantAWriter),2);
  }finally{await db.close();}
});

test('replay checks current object branch access after reassignment',async()=>{
  const db=await setupDatabase();
  try{
    const customer=(await createRecord(db.pool,tenantAWriter,{kind:'customers',key:'branch-customer',payload:{displayName:'Synthetic branch customer'}})).result.record;
    const property=(await createRecord(db.pool,tenantAWriter,{kind:'properties',key:'branch-property',payload:{customerId:customer.id,addressLine1:'1 Test',city:'Austin',stateCode:'TX',postalCode:'75001'}})).result.record;
    const request={kind:'jobs' as const,key:'branch-job',payload:{branchId:branchAId,customerId:customer.id,propertyId:property.id,number:'BRANCH-1',name:'Branch test'}};
    const job=(await createRecord(db.pool,tenantAWriter,request)).result.record;
    await editRecord(db.pool,{...tenantAWriter,branchIds:[branchAId,branchA2Id]},{kind:'jobs',id:job.id,expectedRevision:1,payload:{branchId:branchA2Id}});
    await assert.rejects(createRecord(db.pool,tenantAWriter,request),e=>(e as {status:number}).status===404);
  }finally{await db.close();}
});

test('retryable transaction failure rolls back before one successful retry',async()=>{
  const db=await setupDatabase();let calls=0;
  try{
    const result=await createRecord(db.pool,tenantAWriter,{kind:'customers',key:'retry-deadlock',payload:{displayName:'Retry customer'}},{audit:async(c,ctx,input)=>{
      if(++calls===1)throw Object.assign(Error('Synthetic deadlock'),{code:'40P01'});
      return appendAudit(c,ctx,input);
    }});
    assert.equal(result.replayed,false);assert.equal(calls,2);
    assert.equal(await countScopedRows(db.pool,'customer',tenantAWriter),1);
    assert.equal(await countScopedRows(db.pool,'audit_event',tenantAWriter),1);
  }finally{await db.close();}
});
