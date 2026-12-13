import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';
import {rentalSupplier,rentalTerms} from './inventory-rental-fixture.mjs';
import {equipmentReport} from './inventory-equipment-report.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const branch=fixture.ctx.branchIds[0],supplier=await rentalSupplier(source,branch);
    const equipment=await seedEquipment(source,{ownership:'rented',ownerReference:'North Texas Lift Rental RNT-23.'});
    const hire=await source.save('start_equipment_rental',rentalTerms(equipment,supplier));
    const requested=await source.save('request_equipment_off_hire',{rental:operationPin(hire),day:'2026-01-08',evidence:'Requested pickup Thursday; confirmation outstanding.'});
    const view=await enterInventoryOperations(page,branch);
    const read=async day=>{
      const response=await page.request.get(new URL('/v1/branches/'+branch+'/equipment/rental-exposure?cutoff='+day,page.url()).href);
      assert.equal(response.status(),200,await response.text());
      return (await response.json()).items.find(r=>r.equipmentId===equipment.recordId);
    };
    const friday=await read('2026-01-09'),sunday=await read('2026-01-11');
    assert.equal(friday.overdueCents,'10000');assert.equal(sunday.overdueCents,'10000');assert.equal(sunday.offHireConfirmed,false);
    const query=await equipmentReport(page,'rental-exposure'),screen=await query({cutoff:'2026-01-11'});
    const row=screen.getByRole('table',{name:'Inventory report rows',exact:true}).getByRole('row').filter({hasText:equipment.result.asset.tag});
    await row.getByRole('cell',{name:'off_hire_requested',exact:true}).waitFor();
    const data={rental:requested,lastBillableDay:'2026-01-08',confirmedOn:'2026-01-12',evidence:'Supplier confirmed Thursday surrender on Monday.'};
    const done=await submitOperation(view,'confirm_equipment_off_hire',data);
    await checkOperationResult(view,done,{finalContractCents:'40000',confirmedOn:'2026-01-12'},[done.result.summary]);
    const settled=await read('2026-01-12');assert.equal(settled.overdueCents,'0');assert.equal(settled.accruedCents,'40000');
    assert.equal(settled.confirmation,data.evidence);assert.deepEqual(await read('2026-01-11'),sunday);
    await query({cutoff:'2026-01-12'});await row.getByRole('cell',{name:data.evidence,exact:true}).waitFor();
    console.log('P8CC signed-in Chromium showed the overdue weekday exposure before supplier evidence was known, cleared it on an independent confirmation, and preserved the earlier historical cutoff.');
  }finally{await source.close();}
}
