import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {transferFixture} from '../../dist/tests/helpers/warehouse-transfer.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await transferFixture(source),approval=await s.approve(),shipment=await s.ship(approval,'2');
    const refused=await source.save('refuse_stock_transfer',{shipment:operationPin(shipment),quantity:'2',effectiveDate:s.day,evidence:'Crew truck refused the two unopened units.'},'reviewer');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const report=await page.request.get(new URL(view.base+'/in-transit?cutoff='+s.day,page.url()).href);
    assert.equal(report.status(),200);const [row]=(await report.json()).rows;assert.equal(row.refused,'2');assert.equal(row.inTransit,'2');
    const receipt={refusal:refused,quantity:'2',effectiveDate:s.day,evidence:'Independent main warehouse return acknowledgment.'};
    await submitOperation(view,'receive_refused_transfer',{...receipt,quantity:'3'},409);
    const restored=await submitOperation(view,'receive_refused_transfer',receipt);
    assert.deepEqual(restored.data.refusal,operationPin(refused));assert.equal(restored.result.quantities.usable,'10');
    await checkOperationResult(view,restored,{remainingInTransit:'0',originReturned:'2'},[restored.result.summary]);
    console.log('P8AN signed-in Chromium kept two refused units in transit until the origin acknowledged them, restored the main warehouse to ten and rejected receiving more than was refused.');
  }finally{await source.close();}
}
