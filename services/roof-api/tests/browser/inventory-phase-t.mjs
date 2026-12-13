import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {openShelf} from './inventory-stock-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {opening}=await openShelf(source,'P8T-SCRAP',{damaged:'4'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const fields={source:opening,quantity:'2',effectiveDate:'2026-01-09',reason:'Damaged material confirmed for disposal.',evidence:'Signed scrap ticket T11.'};
    const e=await submitOperation(view,'scrap_damaged_stock',fields);
    assert.deepEqual(e.data.source,operationPin(opening));assert.equal(e.result.quantities.damaged,'2');assert.equal(e.result.quantities.physical,'2');
    await checkOperationResult(view,e,{remainingSourceDamage:'2'},['2']);
    await submitOperation(view,'scrap_damaged_stock',fields,409);
    console.log('P8T signed-in Chromium scrapped two damaged units against the exact source, verified two remained physically, and rejected a repeated disposal.');
  }finally{await source.close();}
}
