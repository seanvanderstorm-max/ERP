import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {valuedWarehouse} from '../../dist/tests/helpers/warehouse-value-flow.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await valuedWarehouse(source,'8','8'),issued=await s.issue('4');
    assert.equal(issued.cost.result.issueCostCents,'4800');
    await s.admit('2','2600','Additional stock after issue at twenty-six dollars a square.');
    const returned=await source.save('return_unused_job_stock',{issue:operationPin(issued.issued),quantity:'1',effectiveDate:s.day,evidence:'One square recovered unused.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={returned,cost:issued.cost,evidence:'Reconcile return to the original four-unit issue.'};
    const restored=await submitOperation(view,'value_unused_job_return',data);
    assert.deepEqual(restored.data.cost,operationPin(issued.cost));assert.deepEqual(restored.data.returned,operationPin(returned));
    await checkOperationResult(view,restored,{returnCostCents:'1200',remainingValueCents:'20800'},[restored.result.summary]);
    await submitOperation(view,'value_unused_job_return',data,409);
    console.log('P8BF signed-in Chromium restored one unit to inventory at its original twelve-dollar issue cost after the pool moved to fourteen dollars, and prevented duplicate recovery.');
  }finally{await source.close();}
}
