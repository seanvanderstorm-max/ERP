import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {fixedAssetFixture} from '../../dist/tests/helpers/warehouse-fixed-assets.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {assetEvidence} from './inventory-asset-document.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await fixedAssetFixture(source),book=await s.book(),document=await assetEvidence(source,s.native.job.id,'tax-workpaper');
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.native.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const data={book,reference:'External tax workpaper WP-1',version:'2',asOf:'2025-03-31',basisCents:'12000.00',deductionsCents:'4000.00',preparedBy:'Outside preparer',document};
      const taxSchedule=await submitOperation(view,'link_asset_tax_schedule',data);
      assert.equal(taxSchedule.data.document.documentId,document.documentId);assert.equal(taxSchedule.data.document.versionId,document.versionId);assert.equal(taxSchedule.data.document.sha256,document.sha256);
      const compared=await submitOperation(view,'compare_asset_books',{book,taxSchedule});
      assert.deepEqual(compared.result.rows.map(r=>r.basis),['Book','Tax']);
      await checkOperationResult(view,compared,{bookCarryingCents:'900000',taxCarryingCents:'800000',differenceCents:'100000'},[compared.result.summary]);
    },'fixed-asset-tax-reviewer',async()=>{});
    console.log('P8CL signed-in Chromium linked an uploaded version of the outside tax workpaper, kept the reported 8,000-dollar tax balance distinct from the 9,000-dollar book balance and traced the difference.');
  }finally{await source.close();}
}
