import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {openShelf,identifyLot} from './inventory-stock-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {opening}=await openShelf(source,'P8Q-HOLD',{usable:'8'});await identifyLot(source,opening,'8');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const values={opening,lot:'LOT-TX-18',quantity:'3',effectiveDate:'2026-01-11',reason:'Hold suspected adhesive defect on this lot.',evidence:'Yard inspection report Q17.'};
    await submitOperation(view,'quarantine_stock',{...values,lot:'OTHER-LOT'},409);
    const e=await submitOperation(view,'quarantine_stock',values);
    assert.equal(e.result.quantities.physical,'8');assert.equal(e.result.quantities.quarantined,'3');
    await checkOperationResult(view,e,{available:'5'},['8','3','5']);
    console.log('P8Q signed-in Chromium held three of eight usable units in their identified lot, rejected an unrelated lot and verified five remained available.');
  }finally{await source.close();}
}
