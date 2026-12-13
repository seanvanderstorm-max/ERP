import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {transferFixture} from '../../dist/tests/helpers/warehouse-transfer.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await transferFixture(source,'8'),second=await source.save('request_stock_transfer',{...s.request.data,evidence:'Competing independent truck request.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={request:s.request,quantity:'6',effectiveDate:s.day,reason:'Allocate six units to the priority shipment.'};
    const approved=await submitOperation(view,'approve_stock_transfer',data);
    await checkOperationResult(view,approved,{available:'4',unapprovedQuantity:'2',commitmentChange:'6'},[approved.result.summary]);
    assert.deepEqual(approved.data.request,operationPin(s.request));
    await submitOperation(view,'approve_stock_transfer',{...data,request:second},409);
    console.log('P8AG signed-in Chromium approved six of eight requested transfer units, confirmed four remained free, and rejected another six-unit approval against that balance.');
  }finally{await source.close();}
}
