import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {warehouseJobStock} from '../../dist/tests/helpers/warehouse-job-stock.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseJobStock(source),reservation=await s.reserve('4');
    const pick=await source.save('pick_reserved_stock',{reservation:operationPin(reservation),quantity:'4',effectiveDate:s.day,evidence:'Picked four for the actual crew.'});
    const issue=await source.save('issue_picked_stock',{pick:operationPin(pick),quantity:'4',costCode:'ROOF-01',effectiveDate:s.day,evidence:'Crew signed for four squares.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input={issue,quantity:'1',effectiveDate:s.day,evidence:'One undamaged square returned to the original shelf.'};
    const returned=await submitOperation(view,'return_unused_job_stock',input);
    assert.deepEqual(returned.data.issue,operationPin(issue));assert.equal(returned.result.quantities.usable,'7');
    assert.deepEqual(returned.result.layerChanges,[{receiptId:s.admission.recordId,stockId:s.stock.stockId,quantity:'1'}]);
    await checkOperationResult(view,returned,{remainingOnJob:'3',jobId:s.job.id,costCode:'ROOF-01'},[returned.result.summary]);
    await submitOperation(view,'return_unused_job_stock',{...input,quantity:'4',evidence:'More than the three still on the job.'},409);
    console.log('P8AD signed-in Chromium returned one of four issued squares to the original receipt and bin, kept three against the job and prevented an excess return.');
  }finally{await source.close();}
}
