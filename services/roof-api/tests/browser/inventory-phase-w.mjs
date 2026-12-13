import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {warehouseJobStock} from '../../dist/tests/helpers/warehouse-job-stock.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseJobStock(source),reservation=await s.reserve('4');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const e=await submitOperation(view,'amend_job_reservation',{reservation,quantity:'3',effectiveDate:s.day,reason:'Crew demand revised down one square.'});
    assert.deepEqual(e.data.reservation,operationPin(reservation));
    await checkOperationResult(view,e,{previousQuantity:'4',authorizedQuantity:'3',available:'7'},['4','3','7']);
    const detail=(await (await page.request.get(new URL(view.base+'/'+e.recordId,page.url()).href)).json());
    assert.equal(detail.items[0].result.authorizedQuantity,'4');
    console.log('P8W signed-in Chromium reduced a four-unit reservation to three and recovered both the original hold and seven available units.');
  }finally{await source.close();}
}
