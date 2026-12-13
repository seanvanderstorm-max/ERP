import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {supplierStockFixture} from '../../dist/tests/helpers/warehouse-value-finance.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await supplierStockFixture(source);
    const accepted=await source.save('receive_purchase_stock',{opening:operationPin(s.opening),receipt:s.intake.data.receipt,quantity:'1',effectiveDate:s.document.data.accountingDate,evidence:'Second physical load received from supplier.'});
    const second=await source.save('value_provisional_receipt',{receipt:operationPin(accepted),classification:operationPin(s.classification),unitCostCents:'1000',evidence:'Attributable second load price.'});
    const membership={...fixture,ctx:{...fixture.ctx,branchIds:s.branches}};
    await withClaimReviewer(page,membership,async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const lines=[{receipt:s.provisional,weight:'1'},{receipt:second,weight:'2'}];
      const input={billLine:s.billLine,lines,evidence:'Weight measured on delivery notes, one part and two parts.'};
      const freight=await submitOperation(view,'allocate_stock_freight',input);
      const charge=BigInt(s.line.freightCents),[one,two]=freight.result.allocations;
      assert.deepEqual(one.receipt,operationPin(s.provisional));assert.deepEqual(two.receipt,operationPin(second));
      assert.equal(BigInt(one.allocatedCents)+BigInt(two.allocatedCents),charge);
      assert.ok(BigInt(one.allocatedCents)*3n>=charge-2n&&BigInt(one.allocatedCents)*3n<=charge+2n);
      assert.equal(BigInt(freight.result.inventoryChangeCents)+BigInt(freight.result.issuedCostChangeCents),charge);
      await checkOperationResult(view,freight,{chargeCents:charge.toString()},[freight.result.summary]);
      const supplierChoice=view.panel.getByRole('combobox',{name:'Source freight line document',exact:true});
      assert.equal(await supplierChoice.inputValue(),'');
      await submitOperation(view,'allocate_stock_freight',input,409);
      assert.equal(await supplierChoice.inputValue(),s.billLine.recordId);
    },'inventory-freight-controller',async()=>{});
    console.log('P8BD signed-in Chromium allocated the actual supplier freight component one-to-two across two reviewed admissions, verified cent conservation and prevented a second allocation.');
  }finally{await source.close();}
}
