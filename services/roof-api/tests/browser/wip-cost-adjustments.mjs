import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {afterToday} from './collection-promise-fixture.mjs';
import {createWipAssignment} from './wip-assignment-fixture.mjs';
import {assembleCostInventory,saveWholeCostClassification} from './wip-classification-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyCostAdjustments(page,fixture){
  const today=afterToday(0),rule=['MIXED','materials','review_required','Inspect material use and approved cost support.'];
  const setup=await createWipAssignment(page,fixture,{policyOptions:{extraRules:[rule]}});
  const state=await assembleCostInventory(page,fixture,[
    {ref:'MAT-100',category:'materials',amount:'1000.00',description:'Roofing panels and excluded samples on one invoice.'},
    {ref:'CR-100',category:'materials',kind:'credit',amount:'-100.00',description:'Credit for roofing materials returned.'}
  ],{setup});
  const original=await saveWholeCostClassification(page,fixture,state,state.items.map(()=>({rule:'MIXED',disposition:'eligible',reason:'Based on the original delivery tickets.'})));
  await original.area.getByRole('region',{name:'Saved cost classification edition 1',exact:true}).waitFor();
  const path=original.path+'/adjustments',area=original.area.getByRole('region',{name:'Reviewed cost adjustments',exact:true});
  const first=await readOnClick(page,path,button(area,'Open cost adjustments'));
  assert.equal(first.originalTotals.eligibleCents,'90000');assert.equal(first.reversedCents,'0');
  async function proof(reason,ref){
    await area.getByLabel('Adjustment date',{exact:true}).fill(today);
    await area.getByRole('textbox',{name:'Cost adjustment reason',exact:true}).fill(reason);
    await area.getByLabel('External evidence reference',{exact:true}).fill(ref);
    await area.getByLabel('Evidence SHA-256',{exact:true}).fill(createHash('sha256').update(ref).digest('hex'));
  }
  async function edit(ref,kind,amount,reason,evidence){
    await button(area,'Adjust cost '+ref+' · 1').click();
    await area.getByRole('combobox',{name:'Adjustment type',exact:true}).selectOption(kind);
    await area.getByRole('combobox',{name:'From cost bucket',exact:true}).selectOption(JSON.stringify(['eligible','MIXED']));
    if(kind==='reclassify'){
      await area.getByRole('combobox',{name:'New policy rule',exact:true}).selectOption('MIXED');
      await area.getByRole('combobox',{name:'New cost classification',exact:true}).selectOption('excluded');
    }
    await area.getByLabel('Adjustment amount',{exact:true}).fill(amount);await proof(reason,evidence);
  }
  async function write(label,expected){
    const [r,saved]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),
      savedCommand(page,path,()=>button(area,label).click())]);
    assert.equal(r.status(),200,await r.text());const body=await r.json(),t=body.adjustedTotals;
    assert.deepEqual([t.sourceCents,t.eligibleCents,t.excludedCents,t.awaitingEvidenceCents,body.reversedCents],expected);
    assert.deepEqual(body.originalTotals,first.originalTotals);return saved.event;
  }
  await edit('MAT-100','reclassify','300.00','Samples left out of the installed roof.','Marked sample ticket 132');
  const move=await write('Save cost adjustment',['90000','60000','30000','0','0']);
  await edit('CR-100','reverse','-101.00','Part of the credit was attributed to a different project.','Vendor credit detail sheet 17');
  await button(area,'Save cost adjustment').click();await area.getByRole('alert').filter({hasText:/exceeds the signed amount/}).waitFor();
  await area.getByLabel('Adjustment amount',{exact:true}).fill('-25.00');
  const reverse=await write('Save cost adjustment',['92500','62500','30000','0','-2500']);
  await button(area,'Void cost adjustment '+move.revision).click();
  await proof('The marked samples actually belong to the installation.','Controller correction ticket 28');
  const voided=await write('Confirm void cost adjustment',['92500','92500','0','0','-2500']);
  const old=await readOnClick(page,path+'/revisions/'+move.revision,button(area,'Open cost adjustment '+move.revision));
  assert.equal(old.event.sha256,move.sha256);assert.equal(reverse.previousSha256,move.sha256);assert.equal(voided.previousSha256,reverse.sha256);
  assert.equal(original.event.totals.eligibleCents,'90000');assert.equal(original.event.inventory.sha256,state.inv.event.sha256);
  await area.getByText(/Marked sample ticket 132/).first().waitFor();
  console.log('P7KA signed-in Chromium reclassified $300, rejected a $101 reversal of a $100 credit, and reversed the supported $25. Voiding the original reclassification restored $925 eligible, with the original $900 classification and its correction evidence retained.');
}
