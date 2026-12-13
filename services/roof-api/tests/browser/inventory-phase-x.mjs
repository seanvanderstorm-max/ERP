import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {warehouseJobStock} from '../../dist/tests/helpers/warehouse-job-stock.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseJobStock(source),reservation=await s.reserve('3');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const e=await submitOperation(view,'cancel_job_reservation',{reservation,effectiveDate:s.day,reason:'Demand cancelled before pickup.',evidence:'Crew change instruction CX-09.'});
    assert.equal(e.status,'released');assert.equal(e.result.effect,undefined);assert.deepEqual(e.data.reservation,operationPin(reservation));
    await checkOperationResult(view,e,{releasedQuantity:'3',available:'10'},['3','10']);
    console.log('P8X signed-in Chromium released the three unpicked units of a cancelled job demand and verified all ten were available with physical stock untouched.');
  }finally{await source.close();}
}
