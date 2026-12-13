import assert from 'node:assert/strict';
import {makePublishedForecast,enterPublishedForecast} from './wip-forecast-fixture.mjs';
import {openAndSavePriceBridge,readOnClick} from './wip-bridge-fixture.mjs';
import {openMeasurement,acceptMeasurement} from './wip-measurement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyCostRemeasurement(page,fixture){
  const f=await makePublishedForecast(page,fixture);
  const price=await openAndSavePriceBridge(page,fixture,f.setup);
  const measurement=await openMeasurement(page,fixture,f.setup);
  const {area,path}=measurement,original=measurement.report.candidate;
  assert.deepEqual([original.eligibleActualCents,original.eligibleForecastCents,original.rawProgressBasisPoints,original.earnedCents],
    ['3200000','8000000','4000','4000000']);
  assert.equal(original.position.price.sha256,price.event.sha256);
  assert.equal(original.position.forecast.sha256,f.event.sha256);
  const first=await acceptMeasurement(page,fixture,measurement,{subject:'earned-original-reviewer',
    reason:'Measure work from approved labor and the original $80,000 forecast.',reviewReason:'Independently verified labor, signed price and forecast. The job earned $40,000.'});
  const revised=await enterPublishedForecast(page,f.area,f.path,{labor:'65000.00',reason:'Revised hours raise the eligible final cost to $100,000.'});
  const {candidate}=await readOnClick(page,path,button(area,'Refresh earned work measurement'));
  assert.deepEqual([candidate.eligibleActualCents,candidate.eligibleForecastCents,candidate.rawProgressBasisPoints,candidate.earnedCents,candidate.priorEarnedCents,candidate.adjustmentCents],
    ['3200000','10000000','3200','3200000','4000000','-800000']);
  assert.equal(candidate.position.forecast.sha256,revised.sha256);
  assert.equal(candidate.prior.sha256,first.accepted.sha256);
  const calculation=area.getByRole('region',{name:'Current earned work calculation',exact:true});
  await calculation.getByText(/−\$8,?000\.00/).first().waitFor();
  await button(calculation,'Open previous accepted measurement').click();
  const prior=calculation.getByRole('region',{name:'Previous accepted measurement',exact:true});
  await prior.getByText(first.accepted.sha256,{exact:true}).waitFor();
  const second=await acceptMeasurement(page,fixture,measurement,{subject:'earned-remeasurement-reviewer',
    reason:'Remeasure the same completed crew work against the higher final forecast.',reviewReason:'Accept the documented $8,000 downward remeasurement.'});
  assert.equal(second.report.accepted.sha256,second.accepted.sha256);
  assert.equal(second.accepted.data.adjustmentCents,'-800000');
  await button(area,'Open measurement event '+second.accepted.revision).waitFor();
  await area.getByLabel('Measurement event edition',{exact:true}).fill(String(first.accepted.revision));
  const retained=await readOnClick(page,path+'/revisions/'+first.accepted.revision,button(area,'Open historical measurement'));
  assert.equal(retained.event.sha256,first.accepted.sha256);
  assert.equal(retained.event.data.position.forecast.sha256,f.event.sha256);
  const historical=area.getByRole('region',{name:'Historical earned work measurement',exact:true});
  await button(historical,'Open measured forecast edition').click();
  await historical.getByRole('region',{name:'Measured forecast edition',exact:true}).getByText(f.event.sha256,{exact:true}).waitFor();
  await button(historical,'Open measured price edition').click();
  await historical.getByRole('region',{name:'Measured price edition',exact:true}).getByText(price.event.sha256,{exact:true}).first().waitFor();
  console.log('P7KI signed-in Chromium independently accepted $40,000 earned on the $80,000 forecast, then $32,000 on the $100,000 forecast. The approved $8,000 downward adjustment retained the original signed price, forecast and measurement.');
}
