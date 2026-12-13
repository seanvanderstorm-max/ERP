import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {stockReceiptFixture} from '../../dist/tests/helpers/warehouse-receipt.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {receipt:accepted,opening}=await stockReceiptFixture(source);
    const receipt=await source.save('receive_purchase_stock',{opening:operationPin(opening),receipt:accepted,quantity:'10',effectiveDate:'2026-10-18',evidence:'Accepted purchase delivery.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const values={receipt,opening,quantity:'2',effectiveDate:'2026-10-19',evidence:'Warehouse return under supplier RMA512.'};
    const e=await submitOperation(view,'return_supplier_stock',values);
    assert.deepEqual(e.data.receipt,operationPin(receipt));assert.equal(e.result.vendorId,receipt.result.vendorId);
    assert.equal(e.result.quantities.usable,'8');
    await checkOperationResult(view,e,{remainingReceiptQuantity:'8'},['8']);
    await submitOperation(view,'return_supplier_stock',{...values,quantity:'9',evidence:'Excess requested supplier return.'},409);
    console.log('P8U signed-in Chromium returned two units to the actual supplier, verified eight remained available against the original receipt and rejected an excess return.');
  }finally{await source.close();}
}
