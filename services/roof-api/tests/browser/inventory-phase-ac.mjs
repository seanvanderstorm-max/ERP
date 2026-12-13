import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {warehouseJobStock} from '../../dist/tests/helpers/warehouse-job-stock.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseJobStock(source),reservation=await s.reserve('4');
    const pick=await source.save('pick_reserved_stock',{reservation:operationPin(reservation),quantity:'4',effectiveDate:s.day,evidence:'Staged four verified squares.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const entry={pick,quantity:'4',costCode:'ROOF-01',effectiveDate:s.day,evidence:'Crew ticket issued four squares.'};
    const issued=await submitOperation(view,'issue_picked_stock',entry);
    assert.deepEqual(issued.data.pick,operationPin(pick));assert.equal(issued.result.quantities.usable,'6');
    assert.equal(issued.result.layerChanges[0].receiptId,s.admission.recordId);
    await checkOperationResult(view,issued,{jobId:s.job.id,costCode:'ROOF-01',remainingPick:'0'},[issued.result.summary]);
    await submitOperation(view,'issue_picked_stock',{...entry,quantity:'1',evidence:'Unpicked fifth unit'},409);
    console.log('P8AC signed-in Chromium issued four picked squares to the active roofing job and cost code, retained the receipt, confirmed six units on hand and blocked a fifth unit.');
  }finally{await source.close();}
}
