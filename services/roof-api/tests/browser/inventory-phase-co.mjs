import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {fixedAssetFixture} from '../../dist/tests/helpers/warehouse-fixed-assets.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {assetEvidence} from './inventory-asset-document.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await fixedAssetFixture(source),book=await s.book(),saleDoc=await assetEvidence(source,s.native.job.id,'bill-of-sale');
    const sale=await source.save('record_asset_disposal',{book:operationPin(book),equipment:operationPin(s.equipment),method:'sale',disposalDate:'2025-10-10',proceedsCents:'200000',document:saleDoc,reason:'Signed sale.'},'reviewer');
    const provisional=await assetEvidence(source,s.native.job.id,'interim-control'),settled=await assetEvidence(source,s.native.job.id,'final-control');
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.native.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const data={disposal:sale,reference:'Independent disposal control R-6',sourceCostCents:'12000.00',sourceDepreciationCents:'9000.00',sourceImpairmentCents:'0.00',sourceProceedsCents:'2000.00',document:settled};
      const variance=await submitOperation(view,'reconcile_asset_disposal',{...data,sourceProceedsCents:'1999.99',document:provisional});
      assert.equal(variance.status,'variance_identified');assert.equal(variance.result.differenceCents,'1');
      const final=await submitOperation(view,'reconcile_asset_disposal',data);
      assert.equal(final.status,'matched');assert.ok(final.result.rows.every(x=>x.differenceCents==='0'));assert.equal(final.data.document.sha256,settled.sha256);
      await checkOperationResult(view,final,{gainLossCents:'-100000',differenceCents:'0',outcome:'loss'},[final.result.summary]);
      await submitOperation(view,'reconcile_asset_disposal',data,409);
    },'fixed-asset-disposal-reviewer',async()=>{});
    console.log('P8CO signed-in Chromium detected a one-cent difference against a separate controller document, then reconciled a 12,000-dollar asset, 9,000 dollars depreciation and 2,000 dollars proceeds to a 1,000-dollar loss.');
  }finally{await source.close();}
}
