import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {stockReceiptFixture} from '../../dist/tests/helpers/warehouse-receipt.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {receipt,opening}=await stockReceiptFixture(source,'8','2');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input=(quantity,evidence)=>({opening,receipt,quantity,effectiveDate:'2026-10-19',evidence});
    await submitOperation(view,'receive_purchase_stock',input('8','Stock the dry eight squares.'));
    await submitOperation(view,'receive_damaged_stock',input('3','Attempt above the two damaged units.'),409);
    const damaged=await submitOperation(view,'receive_damaged_stock',input('2','Separate two damaged squares with dock photos.'));
    assert.deepEqual(damaged.data.receipt,receipt);
    assert.equal(damaged.result.quantities.physical,'10');assert.equal(damaged.result.quantities.usable,'8');assert.equal(damaged.result.quantities.damaged,'2');
    await checkOperationResult(view,damaged,{},['10','8','2']);
    console.log('P8O signed-in Chromium separated two damaged squares from eight usable on one verified receipt, rejected a third damaged unit and reopened the ten-unit total.');
  }finally{await source.close();}
}
