import test from 'node:test';
import assert from 'node:assert/strict';
import {availableDiscrepancySources,canReadMaterialReceipts,canReadDeliveryCases} from '../src/lib/material-workflow.mjs';

test('new discrepancy choices exclude active matches per receipt and retain voided or other receipt matches',()=>{
  const discrepancies=[{key:'damaged:x:'},{key:'rejected:x:'}];
  const sources=[{id:'first',discrepancies},{id:'second',discrepancies},{id:'replacement',discrepancies:[]}];
  for(const state of ['draft','in_review','accepted','resolved']){
    const cases=[{receiptId:'first',discrepancyKey:'damaged:x:',state},{receiptId:'first',discrepancyKey:'rejected:x:',state:'voided'}];
    const focused=availableDiscrepancySources(sources,cases,'first');
    assert.deepEqual(focused,[{id:'first',discrepancies:[{key:'rejected:x:'}]}]);
    assert.deepEqual(availableDiscrepancySources(sources,cases,null),[...focused,sources[1]]);
  }
  assert.deepEqual(sources[0].discrepancies,discrepancies);
});

test('material handoffs require the destination read grants and work for a reader',()=>{
  const grants=['material-receipts:read','purchasing:read','jobs:read','estimates:read','inspections:read','customers:read','properties:read','documents:read'];
  assert.equal(canReadMaterialReceipts(grants),true);
  assert.equal(canReadDeliveryCases(grants),false);
  assert.equal(canReadDeliveryCases([...grants,'delivery-resolution:read']),true);
  for(const removed of grants)assert.equal(canReadMaterialReceipts(grants.filter(v=>v!==removed)),false);
});
