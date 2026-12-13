import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {equipmentPayables} from '../../dist/tests/helpers/equipment-payable-fixture.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';
import {rentalTerms} from './inventory-rental-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await equipmentPayables(source),equipment=await seedEquipment(source,{ownership:'rented',ownerReference:'Synthetic lift rental agreement RNT-23.'});
    const rental=await source.save('start_equipment_rental',rentalTerms(equipment,s.vendor));
    const billLine=await s.bill('35000','RENT-350'),overlap=await s.bill('10000','RENT-100');
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const data={rental,billLine,from:'2026-01-05',through:'2026-01-07',evidence:'Accepted invoice covers three rental weekdays.'};
      const checked=await submitOperation(view,'reconcile_equipment_rental_charge',data);
      assert.equal(checked.status,'variance_identified');assert.deepEqual(checked.data.billLine,billLine);assert.deepEqual(checked.data.rental,operationPin(rental));
      await checkOperationResult(view,checked,{expectedCents:'30000',actualCents:'35000',varianceCents:'5000',nativeAPAlreadyRecorded:true,jobId:s.job.id},[checked.result.summary]);
      await submitOperation(view,'reconcile_equipment_rental_charge',{...data,billLine:overlap,from:data.through},409);
    },'equipment-rental-bill-controller',async()=>{});
    console.log('P8CD signed-in Chromium identified a fifty-dollar variance between a three-hundred-dollar rental and a three-hundred-fifty-dollar native supplier bill, and refused a second bill covering the same day.');
  }finally{await source.close();}
}
