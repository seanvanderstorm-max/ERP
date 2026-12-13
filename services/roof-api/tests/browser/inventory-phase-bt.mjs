import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';
import {equipmentPlan,seedBooking} from './inventory-production-fixture.mjs';
import {equipmentReport} from './inventory-equipment-report.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {plan}=await equipmentPlan(source,fixture.ctx.branchIds[0]),equipment=await seedEquipment(source);
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input={equipment,plan,start:'2026-10-20T13:00:00Z',end:'2026-10-20T17:00:00Z',sourceReference:'Booking for the scheduled roofing crew.'};
    await submitOperation(view,'request_equipment_booking',{...input,end:input.start},409);
    const booked=await submitOperation(view,'request_equipment_booking',input);
    assert.deepEqual(booked.data.plan,plan);assert.equal(booked.status,'requested');
    const get=async at=>(await (await page.request.get(new URL('/v1/branches/'+fixture.ctx.branchIds[0]+'/equipment/'+equipment.recordId+'/availability?at='+encodeURIComponent(at),page.url()).href)).json());
    assert.equal((await get('2026-10-19T14:30:00Z')).state,'available');
    const later=await get('2026-10-20T14:30:00Z');assert.equal(later.state,'requested');assert.deepEqual(later.bookings[0].booking,operationPin(booked));
    await checkOperationResult(view,booked,{},[booked.result.start,booked.result.end]);
    const query=await equipmentReport(page,'availability');
    for(const [at,state] of [['2026-10-19T14:30:00Z','available'],['2026-10-20T14:30:00Z','requested']]){
      const panel=await query({equipment,at});
      await panel.getByRole('group',{name:'Equipment report result',exact:true}).getByText(state,{exact:true}).first().waitFor();
    }
    console.log('P8BT signed-in Chromium created an equipment request against an approved crew interval, rejected a zero interval and verified the lift’s dated available and requested states.');
  }finally{await source.close();}
}
