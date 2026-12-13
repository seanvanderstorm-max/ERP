import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {openShelf,identifyLot} from './inventory-stock-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {opening}=await openShelf(source,'P8S-DAMAGE',{usable:'5',damaged:'1'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const d={opening,lot:'unknown',quantity:'2',effectiveDate:'2026-01-12',evidence:'Damage photograph J-88',reason:'Two units show torn surfaces.'};
    const e=await submitOperation(view,'record_stock_damage',d);
    assert.equal(e.result.quantities.physical,'6');assert.equal(e.result.quantities.companyOwned,'6');assert.equal(e.result.quantities.usable,'3');assert.equal(e.result.quantities.damaged,'3');
    assert.deepEqual(e.result.stockSource,operationPin(opening));
    await checkOperationResult(view,e,{},['6','3']);
    await submitOperation(view,'record_stock_damage',{...d,quantity:'4',evidence:'Insufficient remaining usable stock.'},409);
    console.log('P8S signed-in Chromium moved two units from usable to damaged, preserved six physically owned and rejected recategorizing more than the usable balance.');
  }finally{await source.close();}
}
