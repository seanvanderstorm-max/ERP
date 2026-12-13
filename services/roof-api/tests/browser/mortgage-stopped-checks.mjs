import assert from 'node:assert/strict';
import {createMortgageCase,newHeldCheck,readMortgageCase} from './mortgage-case-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyStoppedChecks(page,fixture){
  const s=await createMortgageCase(page,fixture),originalDay=fixture.claim.data.lossDate;
  const day=n=>new Date(Date.parse(originalDay+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
  const status=s.area.getByRole('region',{name:'Check stops and reissues',exact:true});
  await status.getByLabel('Check stop date',{exact:true}).fill(day(2));
  await status.getByLabel('Check stop reason',{exact:true}).fill('Carrier stopped the original check after a documented mailing problem.');
  await status.getByRole('combobox',{name:'Check stop evidence source',exact:true}).selectOption('external_reference');
  await status.getByLabel('External evidence reference',{exact:true}).fill('Synthetic stop authorization S-157');
  const {event:stop}=await savedCommand(page,s.base,()=>button(status,'Record check stop').click());
  const snapshot=async()=>(await readMortgageCase(page,s.checks,s.base)).report;
  let current=await snapshot();
  assert.equal(current.instrumentStatus.availableCents,'0');assert.equal(current.instrumentStatus.disputedCents,'150001');
  await button(s.checks,'Back to check register').click();
  const replacement=await newHeldCheck(page,fixture,s.checks,{reference:'MORT-R-158',amount:'1000.00',holder:'Synthetic mortgage servicer',date:day(2)});
  await button(s.checks,'Back to check register').click();await button(s.checks,'Browse mortgage cases').click();
  await button(s.checks,'Open mortgage case '+s.reference).click();
  await button(status,'Browse replacement checks').click();
  await status.getByRole('combobox',{name:'Replacement check',exact:true}).selectOption(replacement.checkId);
  await status.getByLabel('Replacement link source',{exact:true}).fill('Lender replacement notice R-158');
  await savedCommand(page,s.base,()=>button(status,'Link replacement check').click());
  current=await snapshot();
  assert.equal(current.instrumentStatus.availableCents,'0');assert.equal(current.instrumentStatus.supersededCents,'100000');
  assert.equal(current.instrumentStatus.disputedCents,'50001');
  await button(s.checks,'Record check release').click();
  await s.checks.getByLabel('Release reference',{exact:true}).fill('PRESTOP-R-11');
  await s.checks.getByLabel('Source reference',{exact:true}).fill('Dated bank release letter received after stop');
  await s.checks.getByLabel('Release date',{exact:true}).fill(day(1));
  await s.checks.getByLabel('Date release was learned',{exact:true}).fill(day(2));
  await s.checks.getByLabel('Released amount (USD)',{exact:true}).fill('200.00');
  await savedCommand(page,'/v1/claims/'+fixture.claim.id+'/held-checks/'+s.initial.checkId+'/releases',()=>button(s.checks,'Save reported release').click());
  current=await snapshot();
  assert.equal(current.currentCheck.remainingCents,'130001');assert.equal(current.instrumentStatus.availableCents,'0');
  assert.equal(current.instrumentStatus.disputedCents,'30001');assert.equal(current.instrumentStatus.supersededCents,'100000');
  const handoff=page.getByRole('region',{name:'Current claim handoff',exact:true});
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/v1/claims/'+fixture.claim.id+'/handoff'),
    button(handoff,'Open claim handoff').click()
  ]);
  assert.equal(response.status(),200,await response.text());
  const {report}=await response.json();
  assert.equal(report.heldChecks.count,2);assert.equal(report.heldChecks.availableCents,'100000');
  assert.equal(report.heldChecks.disputedCents,'30001');assert.equal(report.heldChecks.supersededCents,'100000');
  await handoff.getByText(/Preview captured/).waitFor();
  await button(s.area,'View mortgage case history').click();await s.area.getByText(stop.sha256,{exact:true}).first().waitFor();
  console.log('P7IR signed-in Chromium stopped a $1500.01 instrument, linked a separately registered $1000 replacement, and recorded a genuinely earlier $200 release learned after the stop. The protected handoff counted only the replacement as available, preserved the superseded amount and kept the remaining $300.01 disputed.');
}
