import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {prepaidFixture} from '../../dist/tests/helpers/warehouse-prepaid.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await prepaidFixture(source);
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.payables.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const expense=month=>({...s.expense(month),schedule:s.source});
      await submitOperation(view,'allocate_prepaid_period',expense(2),409);
      const first=await submitOperation(view,'allocate_prepaid_period',expense(1));
      assert.deepEqual(first.data.schedule,operationPin(s.source));
      await checkOperationResult(view,first,{expenseCents:'100000',prepaidChangeCents:'-100000',balanceCents:'1100000',periodNumber:1,periods:12},[first.result.summary]);
      await submitOperation(view,'allocate_prepaid_period',expense(1),409);
    },'prepaid-month-controller',async()=>{});
    console.log('P8CQ signed-in Chromium recognized the first thousand-dollar month under the twelve-month coverage policy, retained eleven thousand dollars and rejected out-of-order or duplicate recognition.');
  }finally{await source.close();}
}
