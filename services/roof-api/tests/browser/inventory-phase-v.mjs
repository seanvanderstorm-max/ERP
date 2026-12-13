import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {warehouseJobStock} from '../../dist/tests/helpers/warehouse-job-stock.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseJobStock(source);
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const fields={opening:s.opening,jobId:s.job,quantity:'4',demandReference:'Demand A roof installation',effectiveDate:s.day,dueDate:'2026-10-23'};
    const e=await submitOperation(view,'reserve_job_stock',fields);
    assert.deepEqual(e.data.jobId,s.job);
    await checkOperationResult(view,e,{authorizedQuantity:'4',available:'6'},['4','6']);
    await submitOperation(view,'reserve_job_stock',{...fields,quantity:'7',demandReference:'Other demand above free stock'},409);
    console.log('P8V signed-in Chromium reserved four squares to the actual job revision and rejected a separate request for seven against the six still available.');
  }finally{await source.close();}
}
