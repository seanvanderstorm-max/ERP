import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {fixedAssetFixture} from '../../dist/tests/helpers/warehouse-fixed-assets.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await fixedAssetFixture(source),classification=await s.classify();
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.native.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const input={classification,inService:'2025-01-12',residualCents:'0.00',months:12,convention:'following_month',evidence:'Written straight-line policy and signed commissioning date.'};
      await submitOperation(view,'create_asset_book_schedule',{...input,residualCents:'12000.01'},409);
      const book=await submitOperation(view,'create_asset_book_schedule',input);
      assert.deepEqual(book.data.classification,operationPin(classification));
      await checkOperationResult(view,book,{firstEligiblePeriod:'2025-02-28',firstChargeCents:'100000',inService:'2025-01-12'},[book.result.summary]);
      const see=cutoff=>submitOperation(view,'inspect_asset_book_schedule',{book,cutoff});
      assert.equal((await see('2025-02-27')).result.accumulatedCents,'0');assert.equal((await see('2025-02-28')).result.carryingCents,'1100000');
      const end=await see('2026-02-28');assert.equal(end.result.carryingCents,'0');assert.equal(end.result.rows.length,12);
    },'fixed-asset-depreciation-reviewer',async()=>{});
    console.log('P8CK signed-in Chromium started straight-line depreciation at the selected following-month convention, confirmed the first thousand-dollar charge and a zero balance after twelve months, and rejected a residual above cost.');
  }finally{await source.close();}
}
