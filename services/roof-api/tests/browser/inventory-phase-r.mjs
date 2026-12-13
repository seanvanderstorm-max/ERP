import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {openShelf,identifyLot} from './inventory-stock-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {opening}=await openShelf(source,'P8R-HOLD',{usable:'8'});await identifyLot(source,opening,'8');
    const hold=await source.save('quarantine_stock',{opening:operationPin(opening),lot:'LOT-TX-18',quantity:'3',effectiveDate:'2026-01-11',reason:'Pending inspection',evidence:'Tagged hold Q17'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input={hold,quantity:'2',effectiveDate:'2026-01-12',evidence:'Independent release of two certified units.'};
    const e=await submitOperation(view,'release_quarantined_stock',input);
    assert.equal(e.result.quantities.usable,'7');assert.equal(e.result.quantities.quarantined,'1');assert.deepEqual(e.data.hold,operationPin(hold));
    await checkOperationResult(view,e,{remainingHeld:'1'},['1','7']);
    await submitOperation(view,'release_quarantined_stock',{...input,evidence:'Attempt to release another two.'},409);
    console.log('P8R signed-in Chromium released two of three units on the exact inspection hold and verified one remained under quarantine.');
  }finally{await source.close();}
}
