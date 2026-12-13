import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {warehouseServiceProfit} from '../../dist/tests/helpers/warehouse-service-profit.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseServiceProfit(source),job={jobId:s.job,ticket:s.ticket};
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:source.admin.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const report={...job,cutoff:s.cutoff,review:'Actual callback costs from this service ticket and its source documents.'};
      const before=await submitOperation(view,'review_service_profitability',report);
      assert.equal(before.result.actualCents,'9650');assert.equal(before.result.observedRevenueCents,'7000');
      const material={...job,handoff:s.inventory,serviceCost:null,evidence:'Added two flashing pieces used exclusively for this ticket.'};
      const stock=await submitOperation(view,'attribute_service_inventory_cost',material);
      assert.equal(stock.result.amountCents,'2400');assert.equal(stock.result.replaces,null);
      await submitOperation(view,'attribute_service_inventory_cost',material,409);
      const fuel={...job,handoff:s.equipment,equipmentLine:s.equipmentLine,serviceCost:s.serviceCost,evidence:'The reviewed fleet expense and existing technician fuel cost are the same purchase.'};
      const equipment=await submitOperation(view,'attribute_service_equipment_cost',fuel);
      assert.deepEqual(equipment.data.equipmentLine,s.equipmentLine);assert.equal(equipment.result.replaces.id,s.serviceCost.id);
      const after=await submitOperation(view,'review_service_profitability',report);
      assert.equal(after.result.rows.find(r=>r.type==='service'&&r.source.id===s.serviceCost.id).countedCents,'0');
      const roof=after.result.roofSections.find(r=>r.sectionId===s.section.id);assert.equal(roof.originJobId,s.originalJob.id);
      assert.deepEqual(roof.installationControl,before.result.roofSections.find(r=>r.sectionId===s.section.id).installationControl);
      assert.equal(roof.installationControl.installationCostCents,s.originalCostCents);assert.match(roof.installationControl.sha256,/^[a-f0-9]{64}$/);
      await checkOperationResult(view,after,{countedServiceCents:'6650',inventoryCents:'2400',equipmentCents:'3000',actualCents:'12050',marginCents:'-5050',callbackCostCents:'12050'},[after.result.summary]);
      const correction={attribution:operationPin(equipment),reason:'Independently moved the evidence back to the native fuel cost.'};
      await submitOperation(view,'withdraw_service_attribution',{...correction,attribution:equipment},409);
      await source.save('withdraw_service_attribution',correction,'reviewer');
      const corrected=await submitOperation(view,'review_service_profitability',report);
      await checkOperationResult(view,corrected,{equipmentCents:'0',countedServiceCents:'9650',inventoryCents:'2400',actualCents:'12050'},[corrected.result.summary]);
      const oldReview=await controller.request.get(new URL(view.base+'/'+after.recordId,controller.url()).href);
      assert.deepEqual((await oldReview.json()).latest,after);
      const old=await controller.request.get(new URL(view.base+'/'+before.recordId,controller.url()).href);
      assert.deepEqual((await old.json()).latest,before);
    },'warranty-cost-controller',async()=>{});
    console.log('P8CU signed-in Chromium traced the callback to the original roof, counted a thirty-dollar fuel charge once, and confirmed a fifty-dollar-and-fifty-cent loss against the seventy-dollar service revenue.');
  }finally{await source.close();}
}
