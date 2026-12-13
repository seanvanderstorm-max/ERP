import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {transferFixture} from '../../dist/tests/helpers/warehouse-transfer.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await transferFixture(source),approval=await s.approve(),shipment=await s.ship(approval,'4');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input={shipment,usable:'3',damaged:'1',effectiveDate:s.day,evidence:'Carrier exception docket, photographic damage to one bundle.'};
    await submitOperation(view,'receive_transfer_damage',{...input,damaged:'2'},409);
    const receipt=await submitOperation(view,'receive_transfer_damage',input);
    assert.deepEqual(receipt.data.shipment,operationPin(shipment));assert.equal(receipt.data.evidence,input.evidence);
    assert.equal(receipt.result.quantities.usable,'3');assert.equal(receipt.result.quantities.damaged,'1');assert.equal(receipt.result.quantities.physical,'4');
    await checkOperationResult(view,receipt,{remainingInTransit:'0'},[receipt.result.summary]);
    console.log('P8AM signed-in Chromium recorded a four-unit delivery as three usable and one damaged, kept the carrier evidence and enforced the original dispatch quantity.');
  }finally{await source.close();}
}
