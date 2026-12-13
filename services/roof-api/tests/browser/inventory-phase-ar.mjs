import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {warehouseJobStock} from '../../dist/tests/helpers/warehouse-job-stock.js';
import {openShelf} from './inventory-stock-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseJobStock(source),{opening}=await openShelf(source,'SEASON',{usable:'20'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={opening,jobId:s.job,quantity:'6',effectiveDate:s.day,expiresOn:'2026-10-28',evidence:'Reserve seasonal siding for scheduled work.'};
    const hold=await submitOperation(view,'reserve_seasonal_stock',data);
    assert.deepEqual(hold.data.jobId,s.job);await checkOperationResult(view,hold,{available:'14'},[hold.result.summary]);
    await submitOperation(view,'reserve_seasonal_stock',{...data,quantity:'15',evidence:'Demand exceeds free seasonal stock.'},409);
    const read=async effectiveDate=>submitOperation(view,'assess_availability',{opening,committed:'0',commitmentReference:'Check seasonal expiry '+effectiveDate,effectiveDate});
    assert.equal((await read('2026-10-28')).result.available,'14');assert.equal((await read('2026-10-29')).result.available,'20');
    console.log('P8AR signed-in Chromium protected six of twenty units for a scheduled job, rejected an overlapping excess, and verified all twenty became available the day after the hold expired.');
  }finally{await source.close();}
}
