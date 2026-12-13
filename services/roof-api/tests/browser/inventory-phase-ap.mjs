import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {transferFixture} from '../../dist/tests/helpers/warehouse-transfer.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await transferFixture(source);
    const input={minimum:'10',maximum:'30',effectiveDate:s.day,evidence:'Branch yard stocking history for shingles.'};
    const yard=await source.save('propose_stocking_levels',{...input,opening:operationPin(s.origin)});
    const truck=await source.save('propose_stocking_levels',{...input,opening:operationPin(s.dest),minimum:'2',maximum:'6',evidence:'Crew truck storage capacity.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    await submitOperation(view,'propose_stocking_levels',{...input,opening:s.origin,maximum:'9'},409);
    const ok=async proposal=>submitOperation(view,'approve_stocking_levels',{proposal,reason:'Reviewed stock by physical location.'});
    const main=await ok(yard),mobile=await ok(truck);
    assert.equal(main.stockId,s.from.stockId);assert.equal(main.result.maximum,'30');assert.equal(main.result.minimum,'10');
    assert.equal(mobile.stockId,s.to.stockId);await checkOperationResult(view,mobile,{minimum:'2',maximum:'6'},[mobile.result.summary]);
    console.log('P8AP signed-in Chromium approved different min/max levels for the same SKU in the warehouse and truck, and rejected a target maximum below the minimum.');
  }finally{await source.close();}
}
