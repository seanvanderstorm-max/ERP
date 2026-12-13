import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const stock=await source.seedStock('P8G-OPEN',{usable:'9',damaged:'0',quarantined:'0',thirdParty:'0'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const values={stockId:stock.stockId,reason:'Open the inventory register from the signed shelf tally.'};
    const event=await submitOperation(view,'establish_opening_stock',values);
    assert.equal(event.result.quantities.physical,'9');assert.equal(event.result.quantities.usable,'9');
    assert.equal(event.data.sourceSha256,stock.sha256);
    await checkOperationResult(view,event,{},['9']);
    await submitOperation(view,'establish_opening_stock',values,409);
    console.log('P8G signed-in Chromium opened nine supported units from a signed count and rejected a second opening for the same stock.');
  }finally{await source.close();}
}

