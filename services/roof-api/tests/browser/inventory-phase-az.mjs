import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const stock=await source.seedStock('P8AZ-METAL');
    const opening=await source.save('establish_opening_stock',{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,reason:'Accepted branch stock quantity before classification.'});
    const proposal=await source.save('propose_stock_cost_policy',{itemClass:'Roof sheet',method:'moving_average',effectiveDate:'2026-04-01',evidence:'Scheduled synthetic moving-average policy v2.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const policy=await submitOperation(view,'approve_stock_cost_policy',{proposal,review:'Controller reviewed the effective start and item class.'});
    await checkOperationResult(view,policy,{itemClass:'Roof sheet',method:'moving_average',effectiveDate:'2026-04-01'},['Roof sheet','moving_average','2026-04-01']);
    const assign={stockId:stock.stockId,policy,effectiveDate:'2026-04-02',evidence:'SKU metal coil assigned to roof sheet on Apr 2.'};
    await submitOperation(view,'classify_stock_sku',{...assign,effectiveDate:'2026-03-31'},409);
    const entry=await submitOperation(view,'classify_stock_sku',assign);
    assert.deepEqual(entry.data.policy,operationPin(policy));
    await checkOperationResult(view,entry,{itemCode:'P8AZ-METAL',itemClass:'Roof sheet',method:'moving_average',effectiveDate:'2026-04-02'},['P8AZ-METAL','Roof sheet','2026-04-02']);
    const branch=fixture.ctx.branchIds[0],oneBranch={...fixture,ctx:{...fixture.ctx,branchIds:[branch]}};
    await withClaimReviewer(page,oneBranch,async operator=>{
      const single=await enterInventoryOperations(operator,branch);
      assert.ok(single.definitions.some(d=>d.action==='establish_opening_stock'));
      assert.ok(!single.definitions.some(d=>d.action==='approve_stock_cost_policy'));
      const get=path=>operator.request.get(new URL(path,operator.url()).href);
      const listing=await get(single.base);assert.equal(listing.status(),200);
      const items=(await listing.json()).items;assert.ok(items.some(e=>e.recordId===opening.recordId));
      assert.ok(!items.some(e=>e.recordId===entry.recordId||e.recordId===policy.recordId));
      const hidden=await get(single.base+'/'+entry.recordId);assert.equal(hidden.status(),404);
      const visible=await get(single.base+'/'+opening.recordId);assert.equal(visible.status(),200);assert.equal((await visible.json()).latest.sha256,opening.sha256);
    },'branch-only-warehouse-operator',async()=>{});
    console.log('P8AZ signed-in Chromium approved a dated moving-average policy, rejected a classification preceding it, and confirmed a single-branch operator could inspect stock quantities while financial forms and saved records stayed restricted.');
  }finally{await source.close();}
}

