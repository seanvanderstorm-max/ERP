import assert from 'node:assert/strict';
import {afterToday} from './collection-promise-fixture.mjs';
import {makeAcceptedPosition,acceptCurrentPosition} from './wip-position-fixture.mjs';
import {saveRollforward} from './wip-rollforward-fixture.mjs';
import {waitForStaffSessionWindow} from './independent-claim-reviewer.mjs';
import {assignAtCutoff} from './wip-assignment-fixture.mjs';
import {recordSignedJobChange,verifySignedJobChange} from './wip-change-fixture.mjs';
import {recordCostSource,verifyCostSources,selectCostInventory} from './wip-cost-fixture.mjs';
import {saveWholeCostClassification} from './wip-classification-fixture.mjs';
import {enterPublishedForecast} from './wip-forecast-fixture.mjs';
import {openAndSavePriceBridge,readOnClick} from './wip-bridge-fixture.mjs';
import {openMeasurement,acceptMeasurement} from './wip-measurement-fixture.mjs';
import {recordBillingLine,reviewBillingLines,externalProof} from './wip-billing-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyPeriodRollforward(page,fixture){
  const today=afterToday(0),prior=await makeAcceptedPosition(page,fixture,{cutoff:afterToday(-1)});
  const anchor=await saveRollforward(page,prior,'First accepted cutoff establishes the opening position.');
  assert.equal(anchor.event.candidate.kind,'opening_anchor');
  await waitForStaffSessionWindow(page);
  const change=await recordSignedJobChange(page,fixture,{ref:'CO-10',amount:'10000.00',description:'Signed addition for expanded flashing coverage.',privateDocument:true});
  await verifySignedJobChange(page,fixture,change);
  const additional=await recordCostSource(page,fixture,{ref:'CREW-8',category:'labor',serviceDate:today,accountingDate:today,amount:'8000.00',description:'Additional audited labor for flashing.'});
  await verifyCostSources(page,fixture,[additional],'rollforward-crew-reviewer');
  const {panel,policy}=prior.setup,assignment=await assignAtCutoff(page,fixture,panel,policy,today);
  const setup={...prior.setup,assignment},items=[...prior.forecast.state.items,additional];
  const inv=await selectCostInventory(page,fixture,setup,items);
  await saveWholeCostClassification(page,fixture,{setup,items,inv},items.map(item=>({rule:'CREW',disposition:'eligible',reason:'Verified direct installation labor on '+item.ref+'.'})));
  const work='/v1/jobs/'+fixture.job.id+'/wip-workpaper';
  const forecastArea=panel.getByRole('region',{name:'Cost forecast',exact:true});
  await button(forecastArea,'Open cost forecast').click();
  const forecast=await enterPublishedForecast(page,forecastArea,work+'/forecasts/'+today,{labor:'57000.00'});
  assert.equal(forecast.totals.eligibleActualCents,'4000000');assert.equal(forecast.totals.eligibleForecastCents,'10000000');
  const price=await openAndSavePriceBridge(page,fixture,setup);
  assert.equal(price.event.data.closingCents,'11000000');
  const m=await openMeasurement(page,fixture,setup);
  const earned=await acceptMeasurement(page,fixture,m,{reason:'Remeasure against signed additions and the additional verified crew work.',
    reviewReason:'Verified current signed price, $40,000 of labor and $100,000 expected final cost.',subject:'rollforward-earned-reviewer'});
  assert.equal(earned.accepted.data.earnedCents,'4400000');
  const area=panel.getByRole('region',{name:'Billing reconciliation',exact:true});
  const billing={...prior.billing,area,cutoff:today,setup,path:work+'/billings/'+today};
  await button(area,'Open billing reconciliation').click();await button(area,'Open billing source register').click();
  const invoice=await recordBillingLine(page,billing,{kind:'invoice',ref:'INV-50',gross:'5000.00',hold:'500.00'});
  await reviewBillingLines(page,fixture,billing,[invoice],'rollforward-billing-reviewer');
  await readOnClick(page,billing.path,button(area,'Refresh billing reconciliation'));
  const save=button(area,'Save billing reconciliation'),form=save.locator('xpath=ancestor::form[1]');
  await form.getByLabel('Billing cutoff reference',{exact:true}).fill('Later ledger including INV-50.');
  await externalProof(form,'Later billing ledger gross $40,000 including $4,000 retained.');
  await savedCommand(page,billing.path,()=>save.click());
  const closing=await acceptCurrentPosition(page,fixture,setup,{subject:'rollforward-position-reviewer',
    reason:'Reconcile revised earned and billed amounts at the later cutoff.',reviewReason:'Verified $44,000 earned and $40,000 billed.'});
  const roll=await saveRollforward(page,closing,'Reconcile signed price, crew cost, forecast, earned and billed work across both approved positions.');
  const c=roll.event.candidate,e=c.effects;
  assert.equal(c.kind,'period_movement');assert.equal(c.tied,true);
  assert.deepEqual([c.opening.positionCents,c.closing.positionCents,e.priceEarnedCents,e.actualCostEarnedCents,e.forecastEarnedCents,
    e.measurementAdjustmentCents,e.billingEffectCents,e.netMovementCents],['-300000','400000','320000','880000','0','0','-500000','700000']);
  assert.equal(c.opening.position.sha256,prior.accepted.sha256);assert.equal(c.closing.position.sha256,closing.accepted.sha256);
  await roll.area.getByLabel('Rollforward edition',{exact:true}).fill(String(roll.event.revision));
  await readOnClick(page,roll.path+'/revisions/'+roll.event.revision,button(roll.area,'Open historical rollforward'));
  const old=roll.area.getByRole('region',{name:'Historical period rollforward',exact:true});
  for(const [side,record] of [['opening',prior],['closing',closing]]){
    const response=await readOnClick(page,record.path+'/revisions/'+record.accepted.revision,button(old,'Open '+side+' position source'));
    assert.equal(response.event.sha256,record.accepted.sha256);
  }
  console.log('P7KQ signed-in Chromium bridged $3,000 overbilled to $4,000 underbilled: $3,200 from signed price, $8,800 from eligible cost and $5,000 of additional billing. The $7,000 movement tied to both independently accepted cutoffs and reopened their original positions.');
}
