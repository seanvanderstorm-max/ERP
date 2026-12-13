import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {equipmentPayables} from '../../dist/tests/helpers/equipment-payable-fixture.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await equipmentPayables(source),billLine=await s.bill('1200000','PREPAID-12000');
    const year=s.native.sourceData.accountingDate.slice(0,4);
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const data={billLine,service:'Annual roofing dispatch subscription',from:year+'-01-01',through:year+'-12-31',principalCents:'12000.00',evidence:'Signed twelve-month supplier coverage and actual invoice.'};
      await submitOperation(view,'declare_prepaid_expense',{...data,principalCents:'12000.01'},409);
      const opened=await submitOperation(view,'declare_prepaid_expense',data);
      assert.deepEqual(opened.data.billLine,billLine);
      await checkOperationResult(view,opened,{principalCents:'1200000',balanceCents:'1200000',billRemainingCents:'0',service:data.service,from:data.from,through:data.through},[opened.result.summary]);
      await submitOperation(view,'declare_prepaid_expense',data,409);
    },'prepaid-opening-controller',async()=>{});
    console.log('P8CP signed-in Chromium opened a twelve-thousand-dollar prepaid schedule against the exact supplier bill and service dates, rejected an excess cent and prevented a duplicate declaration.');
  }finally{await source.close();}
}
