import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {warehousePlanning} from '../../dist/tests/helpers/warehouse-planning.js';
import {openShelf} from './inventory-stock-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehousePlanning(source),need=await source.save('record_scheduled_material_need',s.need(s.plans[0],'16')),alt=await openShelf(source,'ALT',{usable:'8'});
    const proposed=await source.save('propose_stock_substitute',{requirement:operationPin(need),substitute:operationPin(alt.opening),quantity:'4',effectiveDate:s.day,specification:'Roof detail A, edition 2',evidence:'Alternate assembly listing.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const pass=await submitOperation(view,'review_stock_substitute',{proposal:proposed,decision:'approved',reason:'The current supplier listing meets roof detail A.'});
    const input={approval:pass,quantity:'3',effectiveDate:s.day,evidence:'Crew authorized three substitute bundles on the job.'};
    const result=await submitOperation(view,'issue_approved_substitute',input);
    assert.deepEqual(result.data.approval,operationPin(pass));assert.equal(result.result.quantities.usable,'5');
    await checkOperationResult(view,result,{jobId:s.firstJob.id,baseQuantity:'3',fulfilledRequirementId:need.recordId},[result.result.summary]);
    await submitOperation(view,'issue_approved_substitute',{...input,quantity:'2',evidence:'Unsupported extra substitute issue.'},409);
    const forecast=await submitOperation(view,'forecast_scheduled_demand',{opening:s.opening,cutoff:s.day,through:s.through});assert.equal(forecast.result.covered,'3');
    console.log('P8AV signed-in Chromium approved an alternate material against the project specification, issued it to the actual scheduled job and blocked a quantity above the reviewed substitution.');
  }finally{await source.close();}
}
