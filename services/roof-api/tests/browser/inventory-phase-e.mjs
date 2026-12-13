import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const stock=await source.seedStock('LAM-BLIND-441');
    const first=await source.recount(stock,'counter','10'),second=await source.recount(stock,'counter2','12');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const fields={first,second,decision:'second',reason:'Verified twelve bundles on both signed dated records.'};
    await submitOperation(view,'adjudicate_recounts',{...fields,second:first},409);
    const event=await submitOperation(view,'adjudicate_recounts',fields);
    assert.equal(event.status,'resolved');
    assert.deepEqual(event.data.first,operationPin(first));
    assert.deepEqual(event.data.second,operationPin(second));
    assert.equal(event.data.reason,fields.reason);
    await checkOperationResult(view,event,{firstUsable:'10',secondUsable:'12',selectedUsable:'12'},['10','12','Verified 12 usable bundle.']);
    console.log('P8E signed-in Chromium rejected duplicate observation references, adjudicated independent counts of ten and twelve, and reopened the reviewed result of twelve usable bundles.');
  }finally{await source.close();}
}

