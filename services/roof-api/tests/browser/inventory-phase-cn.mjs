import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {fixedAssetFixture} from '../../dist/tests/helpers/warehouse-fixed-assets.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {assetEvidence} from './inventory-asset-document.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await fixedAssetFixture(source),book=await s.book(),document=await assetEvidence(source,s.native.job.id,'signed-sale');
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.native.native.writer.branchIds}},async controller=>{
      const branch=fixture.ctx.branchIds[0],view=await enterInventoryOperations(controller,branch);
      const data={book,equipment:s.equipment,method:'sale',disposalDate:'2025-10-10',proceedsCents:'2000.00',document,reason:'Signed sale and surrender of equipment custody.'};
      await submitOperation(view,'record_asset_disposal',{...data,method:'retirement'},409);
      const sale=await submitOperation(view,'record_asset_disposal',data);
      assert.equal(sale.data.document.sha256,document.sha256);assert.deepEqual(sale.data.equipment,operationPin(s.equipment));
      await checkOperationResult(view,sale,{accumulatedCents:'900000',carryingCents:'300000',proceedsCents:'200000',method:'sale'},[sale.result.summary]);
      const after=await submitOperation(view,'inspect_asset_book_schedule',{book,cutoff:'2026-06-01'});assert.equal(after.result.rows.length,9);assert.equal(after.result.disposal.sha256,sale.sha256);
      const response=await controller.request.get(new URL('/v1/branches/'+branch+'/equipment?search=LIFT-01',controller.url()).href);
      assert.equal((await response.json()).items[0].custody,'disposed');
    },'fixed-asset-disposal-controller',async()=>{});
    console.log('P8CN signed-in Chromium recorded a supported equipment sale after nine depreciation periods, verified future charges stopped and confirmed the lift left available custody.');
  }finally{await source.close();}
}
