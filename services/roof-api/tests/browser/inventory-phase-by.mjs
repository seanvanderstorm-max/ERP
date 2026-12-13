import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';
import {equipmentPlan,seedBooking} from './inventory-production-fixture.mjs';
import {productionCommand} from '../../dist/src/production/service.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const branch=fixture.ctx.branchIds[0],{plan,job,native}=await equipmentPlan(source,branch);
    const equipment=await seedEquipment(source),request=await seedBooking(source,equipment,plan);
    const booking=await source.save('approve_equipment_booking',{booking:operationPin(request),reason:'Reviewed equipment and scheduled crew.'},'reviewer');
    await productionCommand(source.db.pool,native.writer,'revise',{reason:'Verify scope after permit check.'},'equipment-plan-revise',plan.id,plan.revision);
    const draft=await native.getProduction(plan.id);
    await productionCommand(source.db.pool,native.writer,'submit',{reason:'Review scheduled lift dispatch.'},'equipment-plan-submit',plan.id,draft.revision);
    const submitted=await native.getProduction(plan.id),view=await enterInventoryOperations(page,branch);
    const defect=await submitOperation(view,'report_equipment_defect',{equipment,severity:'blocks_use',at:'2026-10-19T14:00:00Z',description:'Hydraulic outrigger leaks during lift test.',evidence:'Inspection photograph 17.'});
    await checkOperationResult(view,defect,{severity:'blocks_use'},[defect.result.summary]);
    await assert.rejects(productionCommand(source.db.pool,native.receiptReviewer,'approve',{sha256:submitted.sha256,reason:'Crew readiness review.'},'equipment-plan-approve',plan.id,submitted.revision),e=>e.message.includes(defect.recordId));
    const denied=await submitOperation(view,'checkout_booked_equipment',{equipment,booking,jobId:job,holderId:source.counter.subject,location:'Roofing crew truck',at:'2026-10-20T13:20:00Z',evidence:'Attempted dispatch before repair.'},409);
    assert.ok(JSON.stringify(denied).includes(defect.recordId));
    console.log('P8BY signed-in Chromium reported an equipment defect and confirmed that the same open defect prevented approval of the crew plan and dispatch of the reserved lift.');
  }finally{await source.close();}
}
