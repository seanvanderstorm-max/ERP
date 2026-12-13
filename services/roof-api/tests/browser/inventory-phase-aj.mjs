import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {transferFixture} from '../../dist/tests/helpers/warehouse-transfer.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await transferFixture(source),approval=await s.approve(),shipment=await s.ship(approval,'4');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input={shipment,quantity:'3',effectiveDate:s.day,evidence:'Destination crew acknowledged three undamaged units.'};
    const arrival=await submitOperation(view,'receive_stock_transfer',input);
    assert.deepEqual(arrival.data.shipment,operationPin(shipment));assert.equal(arrival.result.quantities.usable,'3');
    await checkOperationResult(view,arrival,{remainingInTransit:'1',destinationReceived:'3',transitChange:'-3'},[arrival.result.summary]);
    await submitOperation(view,'receive_stock_transfer',{...input,quantity:'2',evidence:'Two would exceed remaining stock in transit.'},409);
    console.log('P8AJ signed-in Chromium acknowledged three of four shipped units using a different person from the dispatcher, verified one unit remained in transit and rejected receiving two more.');
  }finally{await source.close();}
}
