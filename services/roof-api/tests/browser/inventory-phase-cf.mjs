import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {equipmentPayables} from '../../dist/tests/helpers/equipment-payable-fixture.js';
import {internalEquipmentCost} from './inventory-equipment-cost-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await equipmentPayables(source),{rate,usage,data}=await internalEquipmentCost(source,s.job);
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input={...data,rate,usage};
    await submitOperation(view,'apply_equipment_hourly_rate',{...input,hours:'5'},409);
    const charge=await submitOperation(view,'apply_equipment_hourly_rate',input);
    assert.deepEqual(charge.data.usage,operationPin(usage));assert.deepEqual(charge.data.rate,operationPin(rate));
    await checkOperationResult(view,charge,{internalCents:'10000',externalCents:'0',remainingHours:'0',hourlyCents:'2500'},[charge.result.summary]);
    await submitOperation(view,'apply_equipment_hourly_rate',{...input,hours:'1',evidence:'Same interval used a second time.'},409);
    console.log('P8CF signed-in Chromium assigned four measured hours at an approved twenty-five-dollar internal rate, kept external expense zero and rejected reuse of the exhausted meter interval.');
  }finally{await source.close();}
}
