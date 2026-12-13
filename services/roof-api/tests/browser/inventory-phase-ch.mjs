import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {equipmentPayables} from '../../dist/tests/helpers/equipment-payable-fixture.js';
import {internalEquipmentCost} from './inventory-equipment-cost-fixture.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';
import {rentalTerms} from './inventory-rental-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await equipmentPayables(source),branch=fixture.ctx.branchIds[0];
    const rented=await seedEquipment(source,{tag:'RENTED-23',serial:'LIFT-RENT-23',ownership:'rented',ownerReference:'Synthetic rental contract.'});
    const terms=await source.save('start_equipment_rental',{...rentalTerms(rented,s.vendor),minimumDays:1,dailyCents:'5000'});
    const rental=await source.save('reconcile_equipment_rental_charge',{rental:operationPin(terms),billLine:await s.bill('5000','RENT-50'),from:'2026-01-05',through:'2026-01-05',evidence:'Accepted fifty-dollar daily charge.'});
    const fuel=await source.save('allocate_equipment_expense',{equipment:operationPin(rented),billLine:await s.bill('2000','FUEL-20'),jobId:s.job,expenseType:'fuel',amountCents:'2000',evidence:'Twenty dollars of actual gas expense.'});
    const {data}=await internalEquipmentCost(source,s.job,'1000','3'),charge=await source.save('apply_equipment_hourly_rate',data);
    const paired=await source.save('pair_equipment_cost_recovery',{charge:operationPin(charge),evidence:'Paired the internal use to company recovery.'});
    const proposed=await source.save('prepare_equipment_job_handoff',{jobId:s.job,cutoff:s.native.sourceData.accountingDate,evidence:'Prepared native job equipment costs.'});
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,branch);
      const url=new URL('/v1/branches/'+branch+'/equipment/job-cost-handoffs?jobId='+s.job.id,controller.url());
      const published=async()=>{const r=await controller.request.get(url.href);assert.equal(r.status(),200);return (await r.json()).items;};
      assert.deepEqual(await published(),[]);
      const accepted=await submitOperation(view,'accept_equipment_job_handoff',{proposal:proposed,review:'Checked native rental, fuel and internal hour amounts.'});
      await checkOperationResult(view,accepted,{externalCents:'7000',internalCents:'3000',totalJobCents:'10000',companyNetCents:'7000'},[accepted.result.summary]);
      const [row]=await published();
      assert.deepEqual(row.lines.map(l=>l.source.sha256).sort(),[rental.sha256,fuel.sha256,charge.sha256].sort());assert.equal(row.lines.find(l=>l.kind==='internal').recovery.sha256,paired.sha256);
    },'equipment-handoff-controller',async()=>{});
    console.log('P8CH signed-in Chromium released the independently reviewed equipment handoff with seventy dollars of supplier cost, thirty dollars of internal use and exact billing, usage and recovery sources.');
  }finally{await source.close();}
}
