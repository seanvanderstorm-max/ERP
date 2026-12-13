import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createWipAssignment} from './wip-assignment-fixture.mjs';
import {openAndSavePriceBridge,readOnClick} from './wip-bridge-fixture.mjs';
import {factsPanel} from './wip-contract-fixture.mjs';
import {recordSignedJobChange} from './wip-change-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

async function externalProof(area,wording){
  await area.getByLabel('External evidence reference',{exact:true}).fill(wording);
  await area.getByLabel('Evidence SHA-256',{exact:true}).fill(createHash('sha256').update(wording).digest('hex'));
}
export async function verifyPendingPrice(page,fixture){
  const setup=await createWipAssignment(page,fixture),cutoff=setup.assignment.cutoff;
  const accepted=await openAndSavePriceBridge(page,fixture,setup);
  const path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/pending-changes';
  const facts=factsPanel(page),area=facts.getByRole('region',{name:'Pending job changes',exact:true});
  await button(area,'Open pending job changes').click();
  async function observe(kind,ref,description,amount){
    await button(area,'Record pending job change').click();
    await area.getByRole('combobox',{name:'Pending change type',exact:true}).selectOption(kind);
    for(const [label,value] of [['Pending change reference',ref],['Source party','Owner representative'],['Observation date',cutoff],['Pending change description',description]])
      await area.getByLabel(label,{exact:true}).fill(value);
    if(amount!==null)await area.getByLabel('Potential change amount',{exact:true}).fill(amount);
    await externalProof(area,'Letter '+ref+' '+description);
    const {event}=await savedCommand(page,path,()=>button(area,'Save pending job change').click());
    await button(area,'Open pending change '+ref).waitFor();return event;
  }
  const disputed=await observe('disputed_change','DIS-1','Owner contests the additional soffit work.','4200.00');
  const supplement=await observe('pending_supplement','SUP-9','Repair quantity awaits a written quote.',null);
  const unreviewed=await recordSignedJobChange(page,fixture,{ref:'UNREV-1',amount:'800.00',description:'Signature captured, independent check outstanding.'});
  const route=accepted.path+'/pending';
  const compare=await readOnClick(page,route,button(accepted.panel,'Compare pending changes'));
  const scope=accepted.panel.getByRole('region',{name:'Pending changes at cutoff',exact:true});
  assert.equal(compare.accepted.sha256,accepted.event.sha256);assert.equal(compare.accepted.closingCents,'10000000');
  for(const [e,ref,cents] of [[disputed,'DIS-1','420000'],[supplement,'SUP-9',null],[unreviewed.event,'UNREV-1','80000']]){
    const row=compare.items.find(i=>i.reference===ref);assert.ok(row,ref);assert.equal(row.amountCents,cents);assert.equal(row.sha256,e.sha256);
  }
  await scope.getByRole('row',{name:/SUP-9/}).getByText('Amount not stated',{exact:true}).waitFor();
  await button(scope,'Open pending source DIS-1').click();
  const cited=scope.getByRole('region',{name:'Original pending price source',exact:true});
  await cited.getByText(/Owner contests the additional soffit work/).first().waitFor();
  await button(area,'Open pending change DIS-1').click();
  await button(area,'Resolve pending change').click();
  await area.getByRole('combobox',{name:'Resolution disposition',exact:true}).selectOption('withdrawn');
  await area.getByLabel('Resolution date',{exact:true}).fill(cutoff);
  await area.getByLabel('Pending resolution reason',{exact:true}).fill('Owner withdrew the disputed price in writing.');
  await externalProof(area,'Customer withdrawal letter DIS-1');
  const dPath=new URL(compare.items.find(i=>i.reference==='DIS-1').apiPath,'http://localhost').pathname.split('/revisions/')[0];
  await savedCommand(page,dPath,()=>button(area,'Save pending resolution').click());
  const revised=await readOnClick(page,route,button(accepted.panel,'Refresh pending comparison'));
  assert.equal(revised.accepted.sha256,accepted.event.sha256);assert.equal(revised.accepted.closingCents,'10000000');
  assert.ok(!revised.items.some(i=>i.reference==='DIS-1'));assert.ok(revised.items.some(i=>i.reference==='SUP-9'&&i.amountCents===null));
  assert.ok(revised.items.some(i=>i.reference==='UNREV-1'));
  await button(scope,'Open pending source DIS-1').waitFor({state:'detached'});
  console.log('P7JT signed-in Chromium traced a disputed $4,200 change, a supplement with an unknown amount, and an unreviewed $800 change beside the $100,000 approved bridge. Withdrawing the disputed item kept the original approved total and checksum.');
}
