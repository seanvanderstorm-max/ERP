import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {supplierStockFixture} from '../../dist/tests/helpers/warehouse-value-finance.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await supplierStockFixture(source),date=s.document.data.accountingDate,quantity='1.2',job={id:s.native.job.id,revision:s.native.job.revision};
    const reserve=await source.save('reserve_job_stock',{opening:operationPin(s.opening),jobId:job,quantity,demandReference:'Contemporaneous 1.2-unit job demand.',effectiveDate:date,dueDate:date});
    const pick=await source.save('pick_reserved_stock',{reservation:operationPin(reserve),quantity,effectiveDate:date,evidence:'Pick before freight received.'});
    const issue=await source.save('issue_picked_stock',{pick:operationPin(pick),quantity,effectiveDate:date,costCode:'ROOF-01',evidence:'Actual job consumed 1.2 units.'});
    const cost=await source.save('value_moving_average_issue',{issue:operationPin(issue),classification:operationPin(s.classification),evidence:'Original material cost'});
    const freight=await source.save('allocate_stock_freight',{billLine:s.billLine,lines:[{receipt:operationPin(s.provisional),weight:'1'}],evidence:'Entire freight charge for this receipt.'},'reviewer');
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.branches}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const data={freight,receipt:s.provisional,review:'Use the physical inventory standing when supplier freight was applied.'};
      const traced=await submitOperation(view,'attribute_late_landed_cost',data);
      assert.deepEqual(traced.result.jobAllocations[0].sources,[operationPin(cost)]);
      assert.equal(traced.result.jobAllocations[0].jobId,job.id);assert.equal(traced.result.jobAllocations[0].costCode,'ROOF-01');assert.equal(traced.result.valueEffect,undefined);
      await checkOperationResult(view,traced,{heldQuantity:'0.8',issuedQuantity:'1.2',inventoryCents:'40',issuedCents:'60'},[traced.result.summary]);
      await submitOperation(view,'attribute_late_landed_cost',data,409);
    },'inventory-freight-attribution-controller',async()=>{});
    console.log('P8BI signed-in Chromium traced sixty percent of a late supplier freight charge to the exact job issue and forty percent to the remaining stock, without a second valuation.');
  }finally{await source.close();}
}
