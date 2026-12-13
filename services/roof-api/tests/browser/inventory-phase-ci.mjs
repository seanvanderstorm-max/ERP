import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {fixedAssetFixture} from '../../dist/tests/helpers/warehouse-fixed-assets.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await fixedAssetFixture(source,'1190000','0'),delivery=await s.native.bill('10000','LIFT-DELIVERY');
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.native.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const data={acquisition:s.acquisition,componentType:'delivery',billLine:delivery,description:'Freight to deliver the purchased lift',taxTreatment:'exclude_tax',evidence:'Independently priced native delivery invoice.'};
      await submitOperation(view,'add_asset_acquisition_cost',{...data,billLine:s.principal},409);
      const asset=await submitOperation(view,'add_asset_acquisition_cost',data);
      assert.deepEqual(asset.data.billLine,delivery);assert.deepEqual(asset.result.rows.map(r=>r.type),['purchase','delivery']);
      assert.equal(asset.result.vendorId,s.acquisition.result.vendorId);assert.equal(s.acquisition.result.invoiceDate,s.native.native.sourceData.accountingDate);
      await checkOperationResult(view,asset,{costCents:'1200000',equipmentId:s.equipment.recordId},[asset.result.summary]);
      await submitOperation(view,'allocate_equipment_expense',{equipment:s.equipment,billLine:s.principal,jobId:s.native.job,expenseType:'fuel',amountCents:'0.10',evidence:'Attempted duplicate use of the asset invoice.'},409);
    },'fixed-asset-controller',async()=>{});
    console.log('P8CI signed-in Chromium assembled an 11,900-dollar lift and a separate 100-dollar freight invoice into its 12,000-dollar acquisition cost, and prevented charging the purchase twice.');
  }finally{await source.close();}
}
