import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';
import {valuedWarehouse} from '../../dist/tests/helpers/warehouse-value-flow.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const equipment=await seedEquipment(source);
    const fields={equipment,holderId:source.admin.subject,location:'Crew truck 12',at:'2026-01-02T09:00:00-06:00',sourceReference:'Foreman received keyed tool at 9.'};
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    await submitOperation(view,'transfer_equipment_custody',{...fields,holderId:source.reviewer.subject},409);
    const moved=await submitOperation(view,'transfer_equipment_custody',fields);
    await checkOperationResult(view,moved,{previousHolderId:source.reviewer.subject},['Crew truck 12','checked_out']);
    assert.equal(moved.result.asset.holderId,source.admin.subject);assert.equal(moved.result.asset.at,'2026-01-02T15:00:00.000Z');
    assert.deepEqual(moved.data.equipment,operationPin(equipment));
    const s=await valuedWarehouse(source),{cost}=await s.issue('5');
    const membership={...fixture,ctx:{...fixture.ctx,branchIds:source.admin.branchIds}};
    await withClaimReviewer(page,membership,async reviewer=>{
      const finance=await enterInventoryOperations(reviewer,fixture.ctx.branchIds[0]);
      const transferred=await submitOperation(finance,'handoff_inventory_job_cost',{source:cost,evidence:'Verified physical source for the five-square issue.'});
      const linked=transferred.result.receiptRefs.find(row=>row.receipt.sha256===s.source.receipt.sha256);
      assert.ok(linked);assert.equal(transferred.result.amountCents,'6000');
      const saved=finance.panel.getByRole('group',{name:'Saved operation result',exact:true});
      const exactEdition=saved.getByText(linked.receipt.sha256,{exact:true}).first();
      await exactEdition.waitFor();
      const widths=[];
      for(const width of [651,901]){
        await reviewer.setViewportSize({width,height:844});
        widths.push(await exactEdition.evaluate((el,width)=>{
          const box=el.getBoundingClientRect();
          return {width,usableWidth:Math.round(box.width),left:Math.round(box.left),right:Math.round(box.right),pageWidth:document.documentElement.scrollWidth};
        },width));
      }
      console.log('Receiving source widths: '+JSON.stringify(widths));
      assert.ok(widths.every(g=>g.usableWidth>=60&&g.left>=0&&g.right<=g.width+1&&g.pageWidth<=g.width+1),'The historical source checksum must fit a narrow cost record.');
    },'equipment-custody-source-reviewer',async()=>{});
    console.log('P8BQ signed-in Chromium transferred one tagged tool to a named custodian, verified the prior holder and timestamp, and rejected a redundant same-holder handoff.');
  }finally{await source.close();}
}
