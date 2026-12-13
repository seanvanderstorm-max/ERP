import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';
import {observed,condition} from './inventory-repair-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const equipment=await seedEquipment(source),defect=await source.save('report_equipment_defect',observed(equipment,'Observed hydraulic leak.'));
    const branch=fixture.ctx.branchIds[0],view=await enterInventoryOperations(page,branch);
    const work=await submitOperation(view,'open_equipment_repair',{defect,order:'WO-882',technicianId:source.counter.subject,at:'2026-10-20T08:00:00Z',scope:'Investigate lift hydraulic fluid loss and replace seal.'});
    const completed=await submitOperation(view,'complete_equipment_repair',{order:work,at:'2026-10-20T11:00:00Z',partsCents:'35.00',laborCents:'0.00',evidence:'Supplier invoice for seal',work:'Seal replaced and repair ticket signed.'});
    assert.deepEqual(completed.result.defect,operationPin(defect));assert.equal(completed.result.technicianId,source.counter.subject);
    await checkOperationResult(view,completed,{partsCents:'3500',laborCents:'0',totalCents:'3500'},[completed.result.summary]);
    assert.equal(await condition(page,branch,equipment),'defective');
    console.log('P8BZ signed-in Chromium opened and completed a thirty-five-dollar equipment repair under a named technician, retained its source defect, and verified dispatch remained blocked pending inspection.');
  }finally{await source.close();}
}
