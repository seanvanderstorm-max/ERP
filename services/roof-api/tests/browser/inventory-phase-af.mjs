import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {transferFixture} from '../../dist/tests/helpers/warehouse-transfer.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await transferFixture(source),view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={source:s.origin,destination:s.dest,quantity:'6',effectiveDate:s.day,requiredDate:'2026-01-21',evidence:'Crew truck materials request 802.'};
    await submitOperation(view,'request_stock_transfer',{...data,destination:s.origin},409);
    const requested=await submitOperation(view,'request_stock_transfer',data);
    assert.deepEqual(requested.data.source,operationPin(s.origin));assert.deepEqual(requested.data.destination,operationPin(s.dest));assert.equal(requested.result.effect,undefined);
    await checkOperationResult(view,requested,{requestedQuantity:'6',requiredDate:'2026-01-21',sourceStockId:s.from.stockId,destinationStockId:s.to.stockId},[requested.result.summary]);
    console.log('P8AF signed-in Chromium requested six units from the main warehouse for the crew truck by its required date, retained both physical bins and blocked a same-bin transfer.');
  }finally{await source.close();}
}
