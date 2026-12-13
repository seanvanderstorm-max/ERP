import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {equipmentPayables} from '../../dist/tests/helpers/equipment-payable-fixture.js';
import {internalEquipmentCost} from './inventory-equipment-cost-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {equipmentReport} from './inventory-equipment-report.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await equipmentPayables(source),{data}=await internalEquipmentCost(source,s.job);
    const charge=await source.save('apply_equipment_hourly_rate',data),branch=fixture.ctx.branchIds[0];
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,branch);
      const totals=async()=>{
        const url=new URL('/v1/branches/'+branch+'/equipment/company-costs?cutoff='+charge.result.effectiveDate,controller.url());
        const response=await controller.request.get(url.href);assert.equal(response.status(),200,await response.text());return response.json();
      };
      const prior=await totals();assert.equal(prior.unpairedInternalCents,'10000');
      const input={charge,evidence:'Reviewer paired job equipment allocation with company recovery.'};
      const pair=await submitOperation(view,'pair_equipment_cost_recovery',input);
      await checkOperationResult(view,pair,{jobChargeCents:'10000',internalRecoveryCents:'-10000',externalCents:'0',companyNetCents:'0'},[pair.result.summary]);
      const original=await controller.request.get(new URL(view.base+'/'+charge.recordId,controller.url()).href);
      assert.deepEqual((await original.json()).latest,charge);
      const company=await totals();assert.equal(company.unpairedInternalCents,'0');assert.equal(company.jobChargesCents,'10000');assert.equal(company.companyNetCents,'0');
      const query=await equipmentReport(controller,'company-costs'),panel=await query({cutoff:charge.result.effectiveDate});
      const visible=panel.getByRole('group',{name:'Equipment report result',exact:true});
      for(const [label,expected] of [['Company Net','$0.00'],['Job Charges','$100.00'],['Internal Recovery','−$100.00']]){
        const term=visible.locator('dt').filter({hasText:new RegExp('^'+label+'$')});
        await term.waitFor();
        const value=await term.evaluate(node=>({tag:node.nextElementSibling?.tagName,text:node.nextElementSibling?.textContent}));
        assert.deepEqual(value,{tag:'DD',text:expected},label);
      }
      await submitOperation(view,'pair_equipment_cost_recovery',input,409);
    },'equipment-recovery-controller',async()=>{});
    console.log('P8CG signed-in Chromium kept the hundred-dollar job charge, paired it with exactly one equal negative recovery and proved the combined company cost was zero.');
  }finally{await source.close();}
}
