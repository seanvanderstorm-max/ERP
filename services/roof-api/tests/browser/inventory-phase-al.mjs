import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {transferFixture} from '../../dist/tests/helpers/warehouse-transfer.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await transferFixture(source),a=await s.approve(),expected=await s.ship(a,'4');
    await source.save('receive_stock_transfer',{shipment:operationPin(expected),quantity:'4',effectiveDate:s.day,evidence:'The four listed units were acknowledged.'},'reviewer');
    const other=await source.save('request_stock_transfer',{...s.request.data,quantity:'2',evidence:'Separate transfer order for same crew truck.'});
    const auth=await source.save('approve_stock_transfer',{request:operationPin(other),quantity:'2',effectiveDate:s.day,reason:'Approved second load.'},'reviewer');
    const actual=await s.ship(auth,'2','Separate transfer carrier manifest.');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const extra=await submitOperation(view,'report_transfer_overdelivery',{shipment:expected,quantity:'1',effectiveDate:s.day,evidence:'Truck delivered a fifth unit without an identified ticket.'});
    assert.equal(extra.result.admittedQuantity,'0');assert.equal(extra.result.effect,undefined);
    const match={overdelivery:extra,sourceShipment:actual,quantity:'1',effectiveDate:s.day,evidence:'The extra unit matches a distinct carrier manifest.'};
    await submitOperation(view,'match_transfer_overdelivery',{...match,sourceShipment:expected},409);
    const filled=await submitOperation(view,'match_transfer_overdelivery',match);
    assert.equal(filled.result.quantities.usable,'5');assert.deepEqual(filled.data.sourceShipment,operationPin(actual));
    await checkOperationResult(view,filled,{unmatchedQuantity:'0',destinationReceived:'1'},[filled.result.summary]);
    await submitOperation(view,'match_transfer_overdelivery',{...match,evidence:'Attempting to count that same fifth unit twice.'},409);
    console.log('P8AL signed-in Chromium held a fifth delivered unit outside usable stock, matched it to the separate transfer that supplied it, and prevented it from being counted twice.');
  }finally{await source.close();}
}
