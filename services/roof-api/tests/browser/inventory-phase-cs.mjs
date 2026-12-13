import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {prepaidFixture} from '../../dist/tests/helpers/warehouse-prepaid.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await prepaidFixture(source),expense=await s.release(1);
    const control=await source.save('observe_prepaid_control',{cutoff:s.day,account:'1300 Prepaid',controlCents:'1105000',reference:'Accepted branch control at cutoff.',scope:'All prepaid schedules in this branch, denominated in USD.'});
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.payables.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const result=await submitOperation(view,'reconcile_prepaid_control',{control,review:'Fifty dollars outstanding against the external trial balance.'});
      assert.deepEqual(result.data.control,operationPin(control));assert.ok(result.result.rows.some(row=>row.movements.some(m=>m.sha256===expense.sha256)));
      await checkOperationResult(view,result,{scheduleCents:'1100000',controlCents:'1105000',differenceCents:'5000',disposition:'difference_recorded'},[result.result.summary]);
      await s.release(2);const old=await controller.request.get(new URL(view.base+'/'+result.recordId,controller.url()).href);assert.deepEqual((await old.json()).latest,result);
    },'prepaid-control-reviewer',async()=>{});
    console.log('P8CS signed-in Chromium reconciled eleven thousand dollars of open prepaid coverage to an 11,050-dollar control, traced the fifty-dollar difference and reopened the unchanged snapshot after a later expense.');
  }finally{await source.close();}
}
