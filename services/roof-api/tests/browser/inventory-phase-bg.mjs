import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {valuedWarehouse} from '../../dist/tests/helpers/warehouse-value-flow.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await valuedWarehouse(source,'0','10',0n,'10000');
    const returned=await source.save('return_supplier_stock',{receipt:operationPin(s.received),opening:operationPin(s.opening),quantity:'2',effectiveDate:s.day,evidence:'Supplier took back two unopened units.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={returned,receipt:s.provisional};
    const cost=await submitOperation(view,'value_supplier_stock_return',data);
    assert.deepEqual(cost.data.receipt,operationPin(s.provisional));assert.equal(returned.result.quantities.companyOwned,'8');
    await checkOperationResult(view,cost,{returnCostCents:'20000',remainingValueCents:'80000',historicalReceiptBasisCents:'100000'},[cost.result.summary]);
    await submitOperation(view,'value_supplier_stock_return',data,409);
    console.log('P8BG signed-in Chromium valued two supplier returns against their original ten-unit intake at one hundred dollars each, confirmed eight units and eight hundred dollars remained and blocked duplicate recovery.');
  }finally{await source.close();}
}
