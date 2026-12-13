import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {equipmentPayables} from '../../dist/tests/helpers/equipment-payable-fixture.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await equipmentPayables(source),equipment=await seedEquipment(source),billLine=await s.bill('12000','FUEL-120');
    await withClaimReviewer(page,{...fixture,ctx:{...fixture.ctx,branchIds:s.native.writer.branchIds}},async controller=>{
      const view=await enterInventoryOperations(controller,fixture.ctx.branchIds[0]);
      const input={equipment,billLine,jobId:s.job,expenseType:'fuel',amountCents:'80.00',evidence:'Fuel ticket split by operating hours for the first job.'};
      const first=await submitOperation(view,'allocate_equipment_expense',input);
      assert.deepEqual(first.data.billLine,billLine);assert.equal(first.result.externalCents,'8000');assert.equal(first.result.remainingCents,'4000');
      const second={...input,jobId:s.otherJob,amountCents:'40.00',evidence:'Remaining fuel allocation for second job.'};
      await submitOperation(view,'allocate_equipment_expense',{...second,amountCents:'40.01'},409);
      const end=await submitOperation(view,'allocate_equipment_expense',second);
      await checkOperationResult(view,end,{sourceCents:'12000',remainingCents:'0',externalCents:'4000',jobId:s.otherJob.id,sourceJobId:s.job.id,internalCents:'0'},[end.result.summary]);
    },'equipment-fuel-controller',async()=>{});
    console.log('P8CE signed-in Chromium allocated a real 120-dollar fuel bill as eighty and forty dollars across two jobs, rejected an extra cent and kept the source payable traceable.');
  }finally{await source.close();}
}
