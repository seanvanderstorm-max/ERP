import assert from 'node:assert/strict';
import {makeAcceptedPosition} from './wip-position-fixture.mjs';
import {recordBillingLine,reviewBillingLines,externalProof} from './wip-billing-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyContractPosition(page,fixture){
  const state=await makeAcceptedPosition(page,fixture),{area,path,billing,accepted}=state;
  const a=state.report.candidate.amounts;
  assert.deepEqual([a.earnedCents,a.grossBilledCents,a.retainedIncludedCents,a.positionCents,a.overbilledCents,a.underbilledCents],
    ['3200000','3500000','350000','-300000','300000','0']);
  const current=area.getByRole('region',{name:'Current contract position',exact:true});
  assert.match(await current.getByText('Overbilled',{exact:true}).locator('xpath=following-sibling::dd[1]').innerText(),/\$3,?000\.00/);
  const newLine=await recordBillingLine(page,billing,{kind:'credit',ref:'CR-30',gross:'-3000.00',hold:'-300.00'});
  await reviewBillingLines(page,fixture,billing,[newLine],'billing-balanced-position-controller');
  await readOnClick(page,billing.path,button(billing.area,'Refresh billing reconciliation'));
  const save=button(billing.area,'Save billing reconciliation'),form=save.locator('xpath=ancestor::form[1]');
  await form.getByLabel('Billing cutoff reference',{exact:true}).fill('Reconciled billing ledger with customer credit CR-30.');
  await externalProof(form,'Corrected cutoff ledger including additional $3,000 credit CR-30.');
  await form.getByLabel('Billing reconciliation revision reason',{exact:true}).fill('Apply issued $3,000 credit and its retained amount.');
  await savedCommand(page,billing.path,()=>save.click());
  const revised=await readOnClick(page,path,button(area,'Refresh contract position'));
  assert.equal(revised.candidate.amounts.positionCents,'0');assert.equal(revised.accepted.sha256,accepted.sha256);
  await area.getByLabel('Position edition',{exact:true}).fill(String(accepted.revision));
  const historical=await readOnClick(page,path+'/revisions/'+accepted.revision,button(area,'Open historical contract position'));
  assert.equal(historical.event.sha256,accepted.sha256);
  const old=area.getByRole('region',{name:'Historical contract position',exact:true});
  const measured=await readOnClick(page,state.measurement.path+'/revisions/'+state.earned.accepted.revision,button(old,'Open position measurement'));
  assert.equal(measured.event.sha256,state.earned.accepted.sha256);assert.equal(measured.event.data.earnedCents,'3200000');
  const billed=await readOnClick(page,billing.path+'/revisions/'+billing.event.revision,button(old,'Open position billing reconciliation'));
  assert.equal(billed.event.sha256,billing.event.sha256);assert.equal(billed.event.totals.grossBilledCents,'3500000');
  console.log('P7KN signed-in Chromium reconciled $32,000 accepted earned work and $35,000 gross billings to a $3,000 overbilled position. A later credit balanced the current figures, while the independently accepted position retained its exact measurement and billing editions.');
}
