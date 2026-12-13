import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {warehouseJobStock} from '../../dist/tests/helpers/warehouse-job-stock.js';
import {enterInventoryOperations,submitOperation,checkOperationResult} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseJobStock(source),reservation=await s.reserve('5');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input={reservation,requested:'5',quantity:'3',effectiveDate:s.day,evidence:'Crew documented physical shelf count.',reason:'Only three units found in original bin.'};
    const first=await submitOperation(view,'record_short_pick',input);
    await checkOperationResult(view,first,{pickedQuantity:'3',uncovered:'2',remainingToPick:'2'},[first.result.summary]);
    const empty=await submitOperation(view,'record_short_pick',{...input,requested:'2',quantity:'0',evidence:'Second inspection found no additional usable units.'});
    assert.equal(empty.result.remainingToPick,'2');assert.equal(empty.result.pickedQuantity,'0');
    await submitOperation(view,'record_short_pick',{...input,requested:'2',quantity:'2',evidence:'Full quantity was present.'},409);
    console.log('P8AB signed-in Chromium recorded a three-of-five short pick, kept two units outstanding after a zero-found retry, and rejected a full pick entered as a shortage.');
  }finally{await source.close();}
}
