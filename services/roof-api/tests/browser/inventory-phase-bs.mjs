import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const registered=await seedEquipment(source),checkout=await source.save('transfer_equipment_custody',{equipment:operationPin(registered),holderId:source.admin.subject,location:'Crew truck',at:'2026-01-02T09:00:00-06:00',sourceReference:'Signed checkout to field crew.'});
    const loss=await source.save('report_equipment_missing',{equipment:operationPin(checkout),at:'2026-01-03T09:00:00-06:00',report:'Drill missing after jobsite attendance.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const reinstated=await submitOperation(view,'resolve_equipment_loss',{equipment:loss,decision:'recovered',at:'2026-01-04T08:00:00-06:00',holderId:source.reviewer.subject,location:'North yard',evidence:'Recovered tool barcode photograph',notes:'Received by yard manager for inspection.'});
    assert.equal(reinstated.result.asset.custody,'yard');assert.equal(reinstated.result.asset.condition,'inspection_required');
    assert.deepEqual(reinstated.result.loss,operationPin(loss));
    await checkOperationResult(view,reinstated,{lastHolderId:source.admin.subject},['North yard','inspection_required']);
    console.log('P8BS signed-in Chromium traced the lost tool to its field custodian, recorded its recovery at the yard, and verified inspection was still required.');
  }finally{await source.close();}
}
