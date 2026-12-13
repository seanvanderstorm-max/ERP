import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {purchaseIssuanceFixture} from './helpers/purchase-issuance-fixture.js';
import {purchasingCommand,purchasingRead,purchasingManifest} from '../src/purchasing/service.js';
import {runIssue,issuanceCommand} from '../src/purchasing/issuance.js';
import {materialReceiptRead} from '../src/material-receipts/service.js';

test('P9CH permanent company PO numbers survive concurrent creation, retries, review and supplier acknowledgment',async()=>{
  const db=await setupDatabase();
  try{
    const f=await purchaseIssuanceFixture(db);
    const buy=(key:string)=>purchasingCommand(db.pool,f.ctx,'order','create',f.input,key);
    const [left,right,replay]=await Promise.all([buy('two'),buy('three'),buy('two')]);
    assert.equal(left.result.record.id,replay.result.record.id);
    assert.notEqual(left.result.record.id,right.result.record.id);
    const list:any=await purchasingRead(db.pool,f.ctx,'order','list');
    assert.deepEqual(list.records.map((r:any)=>r.purchaseOrderNumber).sort(),['PO-000001','PO-000002','PO-000003']);
    const single:any=await purchasingRead(db.pool,f.ctx,'order','get',{id:f.prepared.id});
    assert.equal(single.purchaseOrderNumber,'PO-000001');
    assert.equal(single.sha256,f.prepared.sha256);
    const authorized=(await f.authorize()).result.issue;
    assert.equal(authorized.payload.document.purchaseOrderNumber,single.purchaseOrderNumber);
    await issuanceCommand(db.pool,f.authorizer,f.options,'enqueue',authorized.id,authorized.revision,{reason:'Synthetic PO transport'},'queue-po');
    await runIssue(db.pool,f.worker,f.options,authorized.id);
    const src:any=await materialReceiptRead(db.pool,f.ctx,'sources');
    assert.equal(src.records[0].purchaseOrderNumber,single.purchaseOrderNumber);
    const manifest=await purchasingManifest(db.pool,f.ctx);
    assert.equal(manifest.orderNumbers.length,3);
    const denied:any=await purchasingRead(db.pool,{...f.ctx,branchIds:[]},'order','list');
    assert.deepEqual(denied.records,[]);
  }finally{await db.close();}
});
