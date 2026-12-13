import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {agreementFundingFixture} from '../../dist/tests/helpers/warehouse-agreement-funding.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await agreementFundingFixture(source);
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.cash.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const payment={agreement:s.agreement,funding:s.funding,amountCents:'1200.00',policy:'equal_months_with_completed_visit',evidence:'Customer paid for twelve monthly visits at the covered property.'};
      await submitOperation(view,'record_funded_service_coverage',{...payment,amountCents:'1200.01'},409);
      const funded=await submitOperation(view,'record_funded_service_coverage',payment);
      assert.deepEqual(funded.data.agreement,s.agreement);assert.deepEqual(funded.data.funding,s.funding);
      await checkOperationResult(view,funded,{prepaidCents:'120000',unearnedCents:'120000',unassignedFundingCents:'0',months:12},[funded.result.summary]);
      const visit={coverage:funded,delivery:s.delivery,cutoff:s.end,review:'Completed visit on this roof under the funded annual agreement.'};
      await submitOperation(view,'recognize_delivered_coverage',{...visit,cutoff:s.start},409);
      const earned=await submitOperation(view,'recognize_delivered_coverage',visit);
      assert.deepEqual(earned.data.delivery,s.delivery);assert.deepEqual(earned.data.coverage,operationPin(funded));
      await checkOperationResult(view,earned,{earnedCents:'10000',cumulativeEarnedCents:'10000',unearnedCents:'110000',periodEnd:s.end},[earned.result.summary]);
      await submitOperation(view,'recognize_delivered_coverage',visit,409);
    },'customer-agreement-earnings-reviewer',async()=>{});
    console.log('P8CT signed-in Chromium recognized one hundred dollars of a 1,200-dollar funded annual agreement from an actual completed visit, preserved 1,100 dollars unearned, and rejected early, duplicate and excess recognition.');
  }finally{await source.close();}
}
