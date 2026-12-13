import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';
import {observed,repaired,condition} from './inventory-repair-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const equipment=await seedEquipment(source),branch=fixture.ctx.branchIds[0];
    const first=await source.save('report_equipment_defect',observed(equipment,'Hydraulic fluid leak on front jack.'));
    const second=await source.save('report_equipment_defect',observed(equipment,'Damaged outrigger at rear left.'));
    const front=await repaired(source,first,'WO-FRONT'),rear=await repaired(source,second,'WO-REAR');
    const view=await enterInventoryOperations(page,branch);
    const inspect=(defect,repair)=>({defect,repair,at:'2026-10-20T12:00:00Z',finding:'Verified repair and successful operational test.',evidence:'Signed equipment inspection '+defect.recordId});
    await submitOperation(view,'clear_repaired_equipment_defect',inspect(first,rear),409);
    const cleared=await submitOperation(view,'clear_repaired_equipment_defect',inspect(first,front));
    assert.deepEqual(cleared.data.repair,operationPin(front));assert.equal(await condition(page,branch,equipment),'defective');
    const released=await submitOperation(view,'clear_repaired_equipment_defect',inspect(second,rear));
    await checkOperationResult(view,released,{repair:operationPin(rear)},[released.result.summary]);
    assert.equal(await condition(page,branch,equipment),'ready');
    console.log('P8CA signed-in Chromium rejected a repair for the wrong defect, kept the lift blocked after its first independent inspection and released it only after the second defect was cleared.');
  }finally{await source.close();}
}
