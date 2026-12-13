import assert from 'node:assert/strict';
import {assembleCostInventory,saveWholeCostClassification} from './wip-classification-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyCostClassification(page,fixture){
  const state=await assembleCostInventory(page,fixture,[
    {ref:'CREW-22',category:'labor',amount:'32000.00',description:'Direct roofing installation crew.'},
    {ref:'CR-32',category:'labor',kind:'credit',amount:'-500.00',description:'Credit from crew for previously billed hours.'},
    {ref:'OFFICE-3',category:'overhead',amount:'1550.00',description:'Administration staff on this contract.'},
    {ref:'MAT-6',category:'materials',amount:'450.75',description:'Roofing samples pending approval of policy treatment.'}
  ]);
  const decisions=[{rule:'CREW',disposition:'eligible',reason:'Installed roof labor under the signed contract.'},
    {rule:'CREW',disposition:'eligible',reason:'Reverse the amount originally included for crew hours.'},
    {rule:'OFFICE',disposition:'excluded',reason:'The approved policy excludes office administration.'},
    {rule:null,disposition:'awaiting_evidence',reason:'No accepted policy rule covers these uninstalled samples.'}];
  const {area,path,event}=await saveWholeCostClassification(page,fixture,state,decisions);
  const balances=({totals:v})=>[v.sourceCents,v.eligibleCents,v.excludedCents,v.awaitingEvidenceCents];
  assert.deepEqual(balances(event),['3350075','3150000','155000','45075']);
  assert.equal(BigInt(event.totals.eligibleCents)+BigInt(event.totals.excludedCents)+BigInt(event.totals.awaitingEvidenceCents),BigInt(state.inv.event.totalCents));
  assert.equal(event.inventory.sha256,state.inv.event.sha256);assert.equal(event.items.length,4);
  for(const [index,item] of state.items.entries()){
    const row=event.items.find(x=>x.source.sha256===state.verified[index].sha256);assert.ok(row,item.ref);
    assert.equal(row.disposition,decisions[index].disposition);assert.equal(row.reason,decisions[index].reason);
    assert.equal(row.rule?.code??null,decisions[index].rule);
  }
  const old=await readOnClick(page,path+'/revisions/1',button(area,'Open cost classification edition'));
  assert.equal(old.event.sha256,event.sha256);assert.deepEqual(balances(old.event),balances(event));
  await area.getByText(decisions[3].reason,{exact:false}).last().waitFor();
  console.log('P7JW signed-in Chromium reconciled $33,500.75 of source costs to $31,500 eligible, $1,550 excluded and $450.75 awaiting evidence. The saved edition retained the signed credit, named policy rules and an explicit reason for the unclassified materials.');
}
