import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment,returnedEquipment} from './inventory-equipment-fixture.mjs';
import {equipmentReport} from './inventory-equipment-report.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const asset=await seedEquipment(source),returned=await returnedEquipment(source,asset);
    const meter=await source.save('record_equipment_meter_usage',{equipment:operationPin(returned),returned:operationPin(returned),opening:'90',closing:'101',evidence:'Meter readings photograph.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const r=await submitOperation(view,'schedule_equipment_maintenance',{equipment:returned,service:'Hydraulic system service',dueHours:'100',repeatHours:'50',at:'2026-01-02T16:00:00Z',evidence:'Manufacturer schedule interval A.'});
    const date='2026-01-06T20:00:00Z',url=new URL('/v1/branches/'+fixture.ctx.branchIds[0]+'/equipment/maintenance?at='+encodeURIComponent(date),page.url()).href;
    const report=async()=>(await (await page.request.get(url)).json()).items;
    const before=await report();assert.equal(before.length,1);assert.equal(before[0].currentHours,'101');assert.deepEqual(before[0].meter,operationPin(meter));
    const check=await equipmentReport(page,'maintenance'),panel=await check({at:date});
    await panel.getByRole('table',{name:'Inventory report rows',exact:true}).getByRole('cell',{name:'101',exact:true}).first().waitFor();
    const cleared=await submitOperation(view,'record_equipment_service',{rule:r,at:'2026-01-05T16:00:00Z',evidence:'Signed completed scheduled maintenance.'});
    await checkOperationResult(view,cleared,{dueHours:'151'},['151']);
    assert.deepEqual(await report(),[]);
    await check({at:date});await panel.getByText('No matching records.',{exact:true}).waitFor();
    console.log('P8BX signed-in Chromium identified the 101-hour reading beyond the 100-hour maintenance rule, recorded service, and verified that the next due meter became 151.');
  }finally{await source.close();}
}
