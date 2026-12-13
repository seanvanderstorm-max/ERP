import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {transferFixture} from '../../dist/tests/helpers/warehouse-transfer.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await transferFixture(source),approval=await s.approve(),shipment=await s.ship(approval,'4');
    await source.save('receive_stock_transfer',{shipment:operationPin(shipment),quantity:'3',effectiveDate:s.day,evidence:'Three verified at delivery.'},'reviewer');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const missing=await submitOperation(view,'report_transfer_shortage',{shipment,quantity:'1',custodianId:source.counter.subject,effectiveDate:s.day,evidence:'Photographed the manifest and the three units received.'});
    assert.equal(missing.data.custodianId,source.counter.subject);
    await checkOperationResult(view,missing,{shortageChange:'1',remainingInTransit:'1'},[missing.result.summary]);
    const d={shortage:missing,quantity:'1',outcome:'found_destination',effectiveDate:s.day,evidence:'Fourth unit located under the packing cover.'};
    await submitOperation(view,'resolve_transfer_shortage',d,409);
    const reviewed=await source.save('resolve_transfer_shortage',{...d,shortage:operationPin(missing)},'reviewer');
    assert.equal(reviewed.result.remainingShortage,'0');assert.equal(reviewed.result.quantities.physical,'4');
    console.log('P8AK signed-in Chromium assigned proof and a custodian to one missing unit, kept it in transit, blocked self-review and verified an independent resolution restored it to the destination.');
  }finally{await source.close();}
}
