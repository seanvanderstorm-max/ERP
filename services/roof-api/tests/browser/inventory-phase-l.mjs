import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {stockReceiptFixture} from '../../dist/tests/helpers/warehouse-receipt.js';
import {enterInventoryOperations,submitOperation,checkOperationResult} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {opening,receipt,job}=await stockReceiptFixture(source);
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const values={opening,receipt,quantity:'10',effectiveDate:'2026-10-19',evidence:'Dock handoff, ten paid squares physically retained.'};
    await submitOperation(view,'receive_purchase_stock',{...values,quantity:'11'},409);
    const event=await submitOperation(view,'receive_purchase_stock',values);
    assert.deepEqual(event.data.receipt,receipt);assert.equal(event.result.jobId,job.id);assert.equal(event.result.quantities.companyOwned,'10');
    await checkOperationResult(view,event,{baseQuantity:'10',remainingSourceQuantity:'0',sourceUnit:'squares'},['10','0','squares']);
    console.log('P8L signed-in Chromium used the accepted supplier document and line, rejected intake above ten, and verified ten owned squares and zero unallocated from the original receipt.');
  }finally{await source.close();}
}
