import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {stockReceiptFixture} from '../../dist/tests/helpers/warehouse-receipt.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {receipt,job,opening}=await stockReceiptFixture(source,'8','0');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const e=await submitOperation(view,'route_direct_to_job',{receipt,jobId:job,quantity:'8',effectiveDate:'2026-10-19',evidence:'Direct delivery verified on job J docket.'});
    assert.deepEqual(e.data.receipt,receipt);
    await checkOperationResult(view,e,{warehouseQuantity:'0',baseQuantity:'8'},['0','8']);
    await submitOperation(view,'receive_purchase_stock',{opening,receipt,quantity:'1',effectiveDate:'2026-10-19',evidence:'Disallowed warehouse intake from fulfilled direct delivery.'},409);
    console.log('P8N signed-in Chromium routed eight accepted squares directly to their source job, verified zero warehouse intake and rejected reusing one of those units in the warehouse.');
  }finally{await source.close();}
}
