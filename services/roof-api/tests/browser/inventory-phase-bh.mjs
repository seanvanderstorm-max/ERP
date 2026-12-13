import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {supplierStockFixture} from '../../dist/tests/helpers/warehouse-value-finance.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await supplierStockFixture(source,true);
    const returned=await source.save('return_supplier_stock',{receipt:operationPin(s.intake),opening:operationPin(s.opening),quantity:s.line.quantity,effectiveDate:s.document.data.accountingDate,evidence:'Supplier credited physical return.'});
    const claim=await source.save('value_supplier_stock_return',{returned:operationPin(returned),receipt:operationPin(s.provisional)},'reviewer');
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.branches}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const data={credit:s.billLine,claim,amountCents:'15.00',reference:'First fifteen dollars of supplier credit.'};
      const partial=await submitOperation(view,'allocate_inventory_supplier_credit',data);
      assert.deepEqual(partial.data.credit,s.billLine);assert.deepEqual(partial.data.claim,operationPin(claim));
      await checkOperationResult(view,partial,{amountCents:'1500',outstandingClaimCents:'500'},[partial.result.summary]);
      await submitOperation(view,'allocate_inventory_supplier_credit',{...data,amountCents:'5.01',reference:'One cent above the residual.'},409);
      const rest=await submitOperation(view,'allocate_inventory_supplier_credit',{...data,amountCents:'5.00',reference:'Clear the five-dollar inventory claim.'});
      assert.equal(rest.result.outstandingClaimCents,'0');assert.equal(BigInt(partial.result.remainingCreditCents)-BigInt(rest.result.remainingCreditCents),500n);
    },'inventory-credit-controller',async()=>{});
    console.log('P8BH signed-in Chromium applied fifteen dollars of a supplier credit to a twenty-dollar inventory claim, refused excess recovery by one cent, and reconciled the final five dollars.');
  }finally{await source.close();}
}
