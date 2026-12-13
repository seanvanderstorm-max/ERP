import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {prepaidFixture} from '../../dist/tests/helpers/warehouse-prepaid.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await prepaidFixture(source),expenses=[];
    for(const month of [1,2,3])expenses.push(await s.release(month));
    const credit=await s.payables.bill('900000','PREPAID-CANCELLATION','credit');
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.payables.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const input={schedule:s.source,credit,amountCents:'9000.00',effectiveDate:s.day,evidence:'Signed termination and supplier credit for nine unused months.'};
      await submitOperation(view,'terminate_prepaid_expense',{...input,amountCents:'9000.01'},409);
      const closed=await submitOperation(view,'terminate_prepaid_expense',input);
      assert.deepEqual(closed.data.credit,credit);await checkOperationResult(view,closed,{recognizedBeforeCents:'300000',refundCents:'900000',terminationExpenseCents:'0',balanceCents:'0'},[closed.result.summary]);
      for(const expense of expenses){
        const earlier=await controller.request.get(new URL(view.base+'/'+expense.recordId,controller.url()).href);
        assert.equal((await earlier.json()).latest.sha256,expense.sha256);
      }
      await submitOperation(view,'allocate_prepaid_period',{...s.expense(4),schedule:s.source},409);
    },'prepaid-refund-controller',async()=>{});
    console.log('P8CR signed-in Chromium cleared nine thousand dollars of unused prepaid coverage against the exact supplier credit, preserved all three earlier expenses and blocked a fourth monthly release.');
  }finally{await source.close();}
}
