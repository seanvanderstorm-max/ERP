import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {closedStockFixture} from '../../dist/tests/helpers/warehouse-closed-period.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await closedStockFixture(source);
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.branches}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const closed=await submitOperation(view,'seal_stock_valuation_cutoff',{opening:s.opening,cutoff:s.end,evidence:'Original valuation report retained at the prior native period end.'});
      const input={cutoff:closed,provisional:s.provisional,billLine:s.billLine,effectiveDate:s.day,review:'Recognize supplier variance in an independently opened period.'};
      await submitOperation(view,'correct_closed_inventory_cost',{...input,effectiveDate:s.end},409);
      const adjustment=await submitOperation(view,'correct_closed_inventory_cost',input);
      const difference=BigInt(s.line.baseCents)-BigInt(s.line.discountCents)-BigInt(s.provisional.result.provisionalCents);
      assert.equal(adjustment.result.valueEffect.day,s.day);assert.deepEqual(adjustment.data.billLine,s.billLine);
      await checkOperationResult(view,adjustment,{differenceCents:difference.toString(),sealedValueCents:s.provisional.result.provisionalCents},[adjustment.result.summary]);
      const response=await controller.request.get(new URL(view.base+'/'+closed.recordId,controller.url()).href);
      assert.equal(response.status(),200);assert.deepEqual((await response.json()).latest,closed);
      await submitOperation(view,'correct_closed_inventory_cost',input,409);
    },'inventory-close-controller',async()=>{});
    console.log('P8BL signed-in Chromium preserved the original closed-period valuation, rejected backdating, recorded the supplier variance in the approved open period and blocked a second correction.');
  }finally{await source.close();}
}
