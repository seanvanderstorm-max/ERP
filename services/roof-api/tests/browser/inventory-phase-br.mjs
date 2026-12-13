import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const registered=await seedEquipment(source);
    const equipment=await source.save('transfer_equipment_custody',{equipment:operationPin(registered),holderId:source.admin.subject,location:'Crew truck',at:'2026-01-02T09:00:00-06:00',sourceReference:'Signed checkout to field crew.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const event=await submitOperation(view,'inspect_equipment_return',{equipment,holderId:source.reviewer.subject,location:'Repair cage',at:'2026-01-02T16:00:00-06:00',condition:'defective',report:'Damage sheet 682',notes:'Returned with leaking hydraulic fitting.'});
    assert.deepEqual(event.result.checkout,operationPin(equipment));
    await checkOperationResult(view,event,{inspectionReport:'Damage sheet 682'},['Damage sheet 682','defective','Repair cage']);
    await submitOperation(view,'transfer_equipment_custody',{equipment:event,holderId:source.admin.subject,location:'Crew truck',at:'2026-01-03T08:00:00-06:00',sourceReference:'Blocked checkout of defective asset'},409);
    console.log('P8BR signed-in Chromium inspected a tagged lift on return, preserved the signed damage report, and rejected another checkout while defective.');
  }finally{await source.close();}
}
