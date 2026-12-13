import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';
import {rentalSupplier,rentalTerms} from './inventory-rental-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const branch=fixture.ctx.branchIds[0],supplier=await rentalSupplier(source,branch);
    const equipment=await seedEquipment(source,{ownership:'rented',ownerReference:'North Texas Lift Rental RNT-23.'});
    const view=await enterInventoryOperations(page,branch);
    const data={...rentalTerms(equipment,supplier),equipment,dailyCents:'100.00'};
    await submitOperation(view,'start_equipment_rental',{...data,expectedOffHire:'2026-01-04'},409);
    const hire=await submitOperation(view,'start_equipment_rental',data);
    assert.equal(hire.data.supplier.id,supplier.id);assert.equal(hire.data.supplier.revision,supplier.revision);assert.match(hire.data.supplier.sha256,/^[0-9a-f]{64}$/);
    await checkOperationResult(view,hire,{minimumCents:'20000',expectedTermCents:'40000',dailyCents:'10000',calendar:'weekdays'},[hire.result.summary]);
    await submitOperation(view,'start_equipment_rental',data,409);
    console.log('P8CB signed-in Chromium recorded the native supplier and signed weekday rental for one hundred dollars per day, confirmed a two-hundred-dollar minimum and four-hundred-dollar expected term, and rejected overlapping hire.');
  }finally{await source.close();}
}
