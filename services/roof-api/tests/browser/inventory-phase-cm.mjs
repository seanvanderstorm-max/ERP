import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {fixedAssetFixture} from '../../dist/tests/helpers/warehouse-fixed-assets.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {assetEvidence} from './inventory-asset-document.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await fixedAssetFixture(source),book=await s.book(),document=await assetEvidence(source,s.native.job.id,'independent-appraisal');
    const proposal=await source.save('propose_asset_impairment',{book:operationPin(book),effectiveDate:'2025-03-31',supportedCents:'720000',document,reason:'Externally prepared March appraisal.'});
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.native.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const read=cutoff=>submitOperation(view,'inspect_asset_book_schedule',{book,cutoff});
      assert.equal((await read('2025-03-31')).result.carryingCents,'900000');
      const approval=await submitOperation(view,'approve_asset_impairment',{proposal,reason:'Independent approval of the documented third-party appraisal.'});
      await checkOperationResult(view,approval,{priorCarryingCents:'900000',supportedCents:'720000',reductionCents:'180000'},[approval.result.summary]);
      const april=await read('2025-04-30');assert.equal(april.result.rows.at(-1).chargeCents,'80000');assert.equal(april.result.carryingCents,'640000');
      assert.equal((await read('2025-12-31')).result.carryingCents,'0');
    },'fixed-asset-impairment-reviewer',async()=>{});
    console.log('P8CM signed-in Chromium kept the original book value until independent appraisal approval, then verified the 1,800-dollar impairment reduced future straight-line charges and the carrying value.');
  }finally{await source.close();}
}
