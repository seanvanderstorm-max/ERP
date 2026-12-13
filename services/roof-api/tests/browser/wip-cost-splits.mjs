import assert from 'node:assert/strict';
import {createWipAssignment} from './wip-assignment-fixture.mjs';
import {assembleCostInventory,saveWholeCostClassification} from './wip-classification-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyCostSplits(page,fixture){
  const rule=['MIXED','materials','review_required','Review material use against installed work and excluded samples.'];
  const setup=await createWipAssignment(page,fixture,{policyOptions:{extraRules:[rule]}});
  const state=await assembleCostInventory(page,fixture,[
    {ref:'MIX-44',category:'materials',amount:'1000.01',description:'Single invoice for roof materials and samples.'},
    {ref:'CR-44',category:'materials',kind:'credit',amount:'-100.00',description:'Credit for returned mixed roofing materials.'}
  ],{setup});
  const decisions=state.items.map(()=>({rule:'MIXED',disposition:'awaiting_evidence',reason:'Await delivery quantities by installation and samples.'}));
  const {area,path,event:first}=await saveWholeCostClassification(page,fixture,state,decisions);
  await area.getByRole('region',{name:'Saved cost classification edition 1',exact:true}).waitFor();
  assert.equal(first.totals.awaitingEvidenceCents,'90001');
  async function split(ref,values){
    const group=area.getByRole('group',{name:ref+' · 1 · Trinity Roofing Labor',exact:true});
    await button(group,'Split cost '+ref+' · 1').click();
    for(const [i,amount] of values.entries()){
      const n=i+1;
      await group.getByLabel('Portion amount '+n,{exact:true}).fill(amount);
      await group.getByRole('combobox',{name:'Portion rule '+n,exact:true}).selectOption('MIXED');
      await group.getByRole('combobox',{name:'Portion classification '+n,exact:true}).selectOption(i?'excluded':'eligible');
      await group.getByRole('textbox',{name:'Portion reason '+n,exact:true}).fill(i?'Printed sample quantity excluded.':'Installed roof quantity included.');
    }
    return group;
  }
  const positive=await split('MIX-44',['650.01','350.01']);
  await split('CR-44',['-60.00','-40.00']);
  await area.getByLabel('Classification revision reason',{exact:true}).fill('The delivered material tickets identify installed and sample amounts.');
  await button(area,'Save cost classification').click();
  await area.getByRole('alert').waitFor();
  assert.equal(await area.getByRole('region',{name:'Saved cost classification edition 2',exact:true}).count(),0);
  await positive.getByLabel('Portion amount 2',{exact:true}).fill('350.00');
  const {event}=await savedCommand(page,path,()=>button(area,'Save cost classification').click());
  assert.deepEqual(event.totals,{sourceCents:'90001',eligibleCents:'59001',excludedCents:'31000',awaitingEvidenceCents:'0'});
  assert.equal(event.previousSha256,first.sha256);
  for(const [i,row] of state.items.entries()){
    const portion=event.items.find(x=>x.source.sha256===state.verified[i].sha256);
    assert.equal(portion.disposition,'split',row.ref);assert.equal(portion.portions.length,2);
    assert.ok(portion.portions.every(p=>p.rule.code==='MIXED'&&p.rule.wording===rule[3]));
    assert.equal(portion.portions.reduce((n,p)=>n+BigInt(p.amountCents),0n),BigInt(portion.amountCents));
  }
  await area.getByRole('region',{name:'Saved cost classification edition 2',exact:true}).waitFor();
  await area.getByLabel('Classification edition to open',{exact:true}).fill('1');
  const old=await readOnClick(page,path+'/revisions/1',button(area,'Open cost classification edition'));
  assert.equal(old.event.sha256,first.sha256);assert.equal(old.event.totals.awaitingEvidenceCents,'90001');
  await area.getByRole('region',{name:'Historical cost classification',exact:true}).getByText(first.sha256,{exact:true}).waitFor();
  console.log('P7JX signed-in Chromium rejected a one-cent excess, then split a $1,000.01 invoice and a −$100 credit. The $900.01 net reconciled to $590.01 eligible and $310 excluded, with the original whole-line decisions still available.');
}
