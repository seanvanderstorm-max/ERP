import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {crossClose} from '../../dist/tests/helpers/warehouse-cross-close.js';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await crossClose(source),branch=fixture.ctx.branchIds[0];
    const membership={...fixture,ctx:{...fixture.ctx,branchIds:source.admin.branchIds}};
    const prepare={cutoff:s.cutoff,stock:s.stock,prepaid:s.prepaid,evidence:'Month-end stock, equipment, prepaid and warranty control evidence.'};
    let packet;
    await withClaimReviewer(page,membership,async preparer=>{
      const view=await enterInventoryOperations(preparer,branch);
      const search=view.panel.getByRole('searchbox',{name:'Find an inventory action',exact:true});
      const actions=view.panel.getByRole('combobox',{name:'Inventory action',exact:true});
      await search.fill('close preparation');
      await actions.selectOption('prepare_cross_workflow_reconciliation');
      const evidence=view.panel.getByRole('textbox',{name:/^Close preparation evidence/});
      await evidence.fill(prepare.evidence);
      await search.fill('close packet');
      assert.equal(await actions.inputValue(),'prepare_cross_workflow_reconciliation');
      assert.equal(await evidence.inputValue(),prepare.evidence);
      await search.fill('');
      packet=await submitOperation(view,'prepare_cross_workflow_reconciliation',prepare);
      const {stock,prepaid,equipment,service}=packet.result.sections;
      assert.deepEqual(stock.source,operationPin(s.stock));assert.deepEqual(prepaid.source,operationPin(s.prepaid));
      assert.deepEqual([stock.stockValueCents,stock.differenceCents,prepaid.scheduleCents,prepaid.differenceCents],['9600','500','110000','1000']);
      assert.equal(equipment.externalCents,'3000');assert.equal(equipment.internalRecoveryCents,'0');assert.equal(equipment.handoffs.length,1);
      assert.deepEqual([service.observedRevenueCents,service.actualCents,service.marginCents],['7000','12050','-5050']);
      const stockGap=packet.result.differences.find(r=>r.kind==='stock_control'),coverageGap=packet.result.differences.find(r=>r.kind==='prepaid_control');
      assert.deepEqual(stockGap.source,stock.source);assert.deepEqual(coverageGap.source,prepaid.source);
      await checkOperationResult(view,packet,{disposition:'needs_review',cutoff:s.cutoff},[packet.result.summary]);
      await submitOperation(view,'review_cross_workflow_reconciliation',{packet,decision:'acknowledge_differences',review:'Same user attempting to review their own packet.'},409);
    },'cross-close-preparer',async()=>{});
    await withClaimReviewer(page,membership,async reviewer=>{
      const view=await enterInventoryOperations(reviewer,branch);
      const review={packet,decision:'acknowledge_differences',review:'Stock and prepaid GL differences traced separately to accepted control observations.'};
      await submitOperation(view,'review_cross_workflow_reconciliation',{...review,decision:'confirm_matched'},409);
      const approved=await submitOperation(view,'review_cross_workflow_reconciliation',review);
      assert.equal(approved.recordId,packet.recordId);assert.equal(approved.revision,packet.revision+1);
      assert.equal(approved.result.preparedBy,packet.actor);assert.notEqual(approved.actor,packet.actor);
      const corrected=await s.correction();
      const saved=view.panel.getByRole('group',{name:'Saved operation result',exact:true});
      const verifyPath=view.base+'/reconciliations/'+approved.recordId+'/reproduce';
      const [checked]=await Promise.all([
        reviewer.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===verifyPath),
        saved.getByRole('button',{name:'Verify reconciliation sources',exact:true}).click()
      ]);
      assert.equal(checked.status(),200,await checked.text());assert.deepEqual((await checked.json()).packet,operationPin(approved));
      await saved.getByRole('status').filter({hasText:'Reproduced from retained sources · '+s.cutoff+' · Edition '+approved.revision}).waitFor();
      await submitOperation(view,'prepare_cross_workflow_reconciliation',{...prepare,evidence:'Attempt to create another packet using the replaced stock control.'},409);
      const updated=await submitOperation(view,'prepare_cross_workflow_reconciliation',{...prepare,stock:corrected,evidence:'Corrected same-cutoff external stock observation.'});
      assert.equal(updated.result.sections.stock.differenceCents,'0');assert.equal(updated.result.sections.prepaid.differenceCents,'1000');
      assert.notEqual(updated.result.packetSha256,approved.result.packetSha256);
      const check=await submitOperation(view,'reproduce_cross_workflow_reconciliation',{packet:approved});
      await checkOperationResult(view,check,{reproduced:true,packetSha256:approved.result.packetSha256,sections:packet.result.sections,differences:packet.result.differences},[check.result.summary]);
      const request=new URL(view.base+'/reconciliations/'+packet.recordId+'/reproduce',reviewer.url());
      request.search=new URLSearchParams({revision:String(packet.revision),sha256:packet.sha256});
      const old=await reviewer.request.get(request.href);assert.equal(old.status(),200,await old.text());
      const retained=await old.json();assert.deepEqual(retained.packet,operationPin(packet));assert.equal(retained.packetSha256,packet.result.packetSha256);
      assert.deepEqual(retained.sections,packet.result.sections);assert.deepEqual(retained.differences,packet.result.differences);
    },'cross-close-independent-reviewer',async()=>{});
    console.log('P8CV signed-in Chromium traced the four dated controls, rejected self-approval and a false matching outcome, then reproduced the original two differences after a same-cutoff stock correction.');
  }finally{await source.close();}
}
