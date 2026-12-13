import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {valuedWarehouse} from '../../dist/tests/helpers/warehouse-value-flow.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await valuedWarehouse(source);
    const reserved=await source.save('reserve_job_stock',{opening:operationPin(s.opening),jobId:s.source.job,quantity:'5',demandReference:'Five squares for crew',effectiveDate:s.day,dueDate:s.day});
    const picked=await source.save('pick_reserved_stock',{reservation:operationPin(reserved),quantity:'5',effectiveDate:s.day,evidence:'Five squares picked.'});
    const issue=await source.save('issue_picked_stock',{pick:operationPin(picked),quantity:'5',costCode:'ROOF-01',effectiveDate:s.day,evidence:'Crew received five squares.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input={issue,classification:s.classification,evidence:'Warehouse moving-average valuation.'};
    const result=await submitOperation(view,'value_moving_average_issue',input);
    assert.deepEqual(result.data.issue,operationPin(issue));assert.equal(issue.result.quantities.companyOwned,'15');
    await checkOperationResult(view,result,{jobId:s.source.job.id,costCode:'ROOF-01',baseQuantity:'5',issueCostCents:'6000',remainingValueCents:'18000'},[result.result.summary]);
    await submitOperation(view,'value_moving_average_issue',input,409);
    console.log('P8BE signed-in Chromium valued five of twenty squares at a twelve-dollar moving average, observed sixty dollars issued and 180 dollars left across fifteen squares, and rejected duplicate costing.');
  }finally{await source.close();}
}
