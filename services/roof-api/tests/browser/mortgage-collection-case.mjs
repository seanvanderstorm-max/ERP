import assert from 'node:assert/strict';
import {createMortgageCase,newHeldCheck,readMortgageCase,releaseHeldCheck} from './mortgage-case-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyMortgageCase(page,fixture){
  const s=await createMortgageCase(page,fixture,{partiallyReleased:true});
  assert.equal(s.case.heldCheck.faceCents,'150001');
  assert.equal(s.case.heldCheck.releasedCents,'10000');assert.equal(s.case.heldCheck.remainingCents,'140001');
  assert.equal(s.case.payerName,'Synthetic property insurance');assert.equal(s.case.heldCheck.holder,'Synthetic mortgage servicer');
  await button(s.checks,'Back to check register').click();
  const second=await newHeldCheck(page,fixture,s.checks,{reference:'JOINT-TEST-402',type:'joint_check',amount:'333.33',holder:'Another custodian'});
  const otherPath='/v1/claims/'+fixture.claim.id+'/held-checks/'+second.checkId+'/mortgage-case';
  const other=await readMortgageCase(page,s.checks,otherPath);
  assert.equal(other.report.case,null);assert.equal(other.report.currentCheck.remainingCents,'33333');
  await button(s.checks,'Back to check register').click();await button(s.checks,'Browse mortgage cases').click();
  await button(s.checks,'Open mortgage case '+s.reference).click();
  const released=await releaseHeldCheck(page,s.checks,fixture,s.initial,'LATER-2','400.01');
  const {area,report}=await readMortgageCase(page,s.checks,s.base);
  assert.equal(report.case.caseId,s.case.caseId);assert.equal(report.case.heldCheck.sha256,s.current.sha256);
  assert.equal(report.case.heldCheck.remainingCents,'140001');assert.equal(report.currentCheck.remainingCents,'100000');
  assert.equal(report.currentCheck.sha256,released.sha256);assert.equal(report.financialEffect,'none');
  const text=await area.innerText();
  for(const label of ['Held when opened','Held now','Synthetic property insurance','Synthetic mortgage servicer',s.reference]){
    assert.ok(text.includes(label),label+' missing from mortgage case');
  }
  assert.match(text,/\$1,?400\.01/);assert.match(text,/\$1,?000\.00/);
  await button(s.checks,'Back to check register').click();
  const secondRow=s.checks.getByRole('article').filter({hasText:'JOINT-TEST-402'});
  await button(secondRow,'Open check').click();
  const untouched=await readMortgageCase(page,s.checks,otherPath);
  assert.equal(untouched.report.case,null);assert.equal(untouched.report.currentCheck.sha256,second.sha256);
  console.log('P7IG signed-in Chromium opened a mortgage collection case from a partially released check, retained its original $1400.01 hold and payer after the current hold fell to $1000.00, and verified a separate joint check on the same job retained its own $333.33 balance.');
}
