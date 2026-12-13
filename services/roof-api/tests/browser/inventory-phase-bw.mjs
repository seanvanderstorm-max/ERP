import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment,returnedEquipment} from './inventory-equipment-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const asset=await seedEquipment(source),returned=await returnedEquipment(source,asset);
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const request={equipment:returned,returned,opening:'50',closing:'57',evidence:'Meter photos before and after the returned hire.'};
    await submitOperation(view,'record_equipment_meter_usage',{...request,closing:'47'},409);
    const result=await submitOperation(view,'record_equipment_meter_usage',request);
    assert.deepEqual(result.data.returned,operationPin(returned));
    await checkOperationResult(view,result,{opening:'50',closing:'57',usageHours:'7'},['50','57','7']);
    console.log('P8BW signed-in Chromium rejected a decreasing meter and confirmed seven actual hours from the original fifty to fifty-seven on a closed custody interval.');
  }finally{await source.close();}
}
