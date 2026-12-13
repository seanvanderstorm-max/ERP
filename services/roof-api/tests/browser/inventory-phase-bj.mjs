import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {valuedOpening} from './inventory-valuation-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await valuedOpening(source,'COUNT-COST','12','14400');
    const a=await source.recount(s.stock,'counter','10'),b=await source.recount(s.stock,'counter2','10');
    const adjudication=await source.save('adjudicate_recounts',{first:operationPin(a),second:operationPin(b),decision:'first',reason:'Both independent counters recorded ten.'});
    const proposed=await source.save('propose_quantity_adjustment',{adjudication:operationPin(adjudication),bookQuantity:'12',bookReference:'Reviewed opening stock valuation',reason:'Two-unit shortage confirmed.'});
    const adjustment=await source.save('approve_quantity_adjustment',{proposal:operationPin(proposed),reason:'Approved after verifying count sheets.'},'reviewer');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={adjustment,classification:s.classification,review:'Use the approved twelve-dollar carrying rate.'};
    const valued=await submitOperation(view,'value_stock_count_adjustment',data);
    assert.deepEqual(valued.data.adjustment,operationPin(adjustment));
    await checkOperationResult(view,valued,{quantityChange:'-2',ownedBefore:'12',ownedAfter:'10',adjustmentCents:'-2400',remainingValueCents:'12000'},[valued.result.summary]);
    await submitOperation(view,'value_stock_count_adjustment',data,409);
    console.log('P8BJ signed-in Chromium valued an independently authorized two-unit shortage at twenty-four dollars, closed at ten units worth one hundred twenty dollars and rejected a repeated adjustment.');
  }finally{await source.close();}
}
