import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {fixedAssetFixture} from '../../dist/tests/helpers/warehouse-fixed-assets.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await fixedAssetFixture(source),policy=await s.capitalPolicy();
    const drill=await seedEquipment(source,{tag:'DRILL-QA',serial:'DR-0020',name:'Cordless drill',at:'2025-01-01T10:00:00Z'});
    const billLine=await s.native.bill('20000','DRILL-200');
    const low=await source.save('record_asset_acquisition',{...s.acquisition.data,equipment:operationPin(drill),billLine,description:'Cordless drill at 200 dollars.'});
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.native.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const d={acquisition:s.acquisition,policy,decision:'capitalize',reason:'Observed assembly exceeds the written threshold.'};
      const lift=await submitOperation(view,'decide_asset_classification',d);
      assert.equal(lift.status,'capitalized');assert.deepEqual(lift.data.policy,operationPin(policy));assert.equal(lift.result.thresholdCents,'250000');
      await submitOperation(view,'decide_asset_classification',{...d,acquisition:low},409);
      const tool=await submitOperation(view,'decide_asset_classification',{...d,acquisition:low,decision:'expense',reason:'Two-hundred-dollar tool is below the supplied policy.'});
      assert.equal(tool.status,'expensed');await checkOperationResult(view,tool,{policyVersion:'1',costCents:'20000',equipmentId:drill.recordId},[tool.result.summary]);
    },'fixed-asset-classification-reviewer',async()=>{});
    console.log('P8CJ signed-in Chromium applied the same documented 2,500-dollar threshold to a purchased lift and a 200-dollar tool, retaining each independently reviewed decision and policy edition.');
  }finally{await source.close();}
}
