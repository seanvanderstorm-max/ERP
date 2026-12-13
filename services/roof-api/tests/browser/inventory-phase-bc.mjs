import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {supplierStockFixture} from '../../dist/tests/helpers/warehouse-value-finance.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {line,billLine,provisional,branches}=await supplierStockFixture(source);
    const membership={...fixture,ctx:{...fixture.ctx,branchIds:branches}};
    await withClaimReviewer(page,membership,async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const data={provisional,billLine,review:'Reviewed the same original supplier line and retained material, excluding freight and tax.'};
      const receipt=await submitOperation(view,'reconcile_stock_purchase_price',data);
      assert.deepEqual(receipt.data.billLine,billLine);assert.deepEqual(receipt.data.provisional,operationPin(provisional));
      const netMaterial=BigInt(line.baseCents)-BigInt(line.discountCents),quoted=BigInt(provisional.result.provisionalCents);
      const difference=netMaterial-quoted;
      assert.equal(BigInt(receipt.result.inventoryChangeCents)+BigInt(receipt.result.issuedCostChangeCents),difference);
      await checkOperationResult(view,receipt,{invoiceMaterialCents:netMaterial.toString(),differenceCents:difference.toString(),provisionalCents:quoted.toString()},[receipt.result.summary]);
      const supplierChoice=view.panel.getByRole('combobox',{name:'Supplier bill line document',exact:true});
      assert.equal(await supplierChoice.inputValue(),'');
      await submitOperation(view,'reconcile_stock_purchase_price',data,409);
      assert.equal(await supplierChoice.inputValue(),billLine.recordId);
    },'inventory-entity-controller',async()=>{});
    console.log('P8BC signed-in Chromium reconciled the supplier bill to its exact physical intake, independently recomputed price net of discount, and rejected duplicate reconciliation.');
  }finally{await source.close();}
}
