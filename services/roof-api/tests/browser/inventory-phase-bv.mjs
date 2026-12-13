import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';
import {equipmentPlan,seedBooking} from './inventory-production-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {plan,job}=await equipmentPlan(source,fixture.ctx.branchIds[0]),equipment=await seedEquipment(source);
    const request=await seedBooking(source,equipment,plan);
    const booking=await source.save('approve_equipment_booking',{booking:operationPin(request),reason:'Checked equipment and crew plan.'},'reviewer');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input={equipment,booking,jobId:job,holderId:source.counter.subject,location:'Crew truck 12',at:'2026-10-20T13:20:00Z',evidence:'Signed dispatch note from yard.'};
    await submitOperation(view,'checkout_booked_equipment',{...input,at:'2026-10-20T12:00:00Z'},409);
    const e=await submitOperation(view,'checkout_booked_equipment',input);
    assert.equal(e.result.asset.holderId,source.counter.subject);
    await checkOperationResult(view,e,{plannedStart:'2026-10-20T13:00:00.000Z',actualStart:'2026-10-20T13:20:00.000Z'},['checked_out','Crew truck 12']);
    console.log('P8BV signed-in Chromium checked equipment out twenty minutes after its scheduled start and rejected dispatch outside the booked crew interval.');
  }finally{await source.close();}
}
