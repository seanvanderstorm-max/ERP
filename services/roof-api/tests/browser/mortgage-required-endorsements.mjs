import assert from 'node:assert/strict';
import {createEndorsementRequirements,endorsementCard} from './mortgage-endorsement-fixture.mjs';
import {readMortgageCase} from './mortgage-case-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyRequiredEndorsements(page,fixture){
  const s=await createEndorsementRequirements(page,fixture),[owner,trustee]=s.payees;
  assert.notEqual(owner.id,trustee.id);
  await s.endorsements.getByText('2 outstanding endorsements',{exact:false}).waitFor();
  for(const payee of s.payees){
    const text=await payee.article.innerText();
    for(const value of [payee.source,payee.reference,payee.date])assert.ok(text.includes(value),value+' absent for '+payee.reference);
  }
  await button(trustee.article,'Withdraw requirement').click();
  const reason='Lender confirmed the trustee line was for a different parcel.';
  await s.endorsements.getByLabel('Withdrawal reason',{exact:true}).fill(reason);
  await s.endorsements.getByLabel('Withdrawal source reference',{exact:true}).fill('Corrected lender letter page 5');
  await s.endorsements.getByLabel('Withdrawal instruction date',{exact:true}).fill(fixture.claim.data.lossDate);
  const {event}=await savedCommand(page,s.base,()=>button(s.endorsements,'Save requirement withdrawal').click());
  assert.equal(event.data.payeeId,trustee.id);
  await s.endorsements.getByText('1 outstanding endorsement',{exact:false}).waitFor();
  await button(s.checks,'Back to check register').click();await button(s.checks,'Browse mortgage cases').click();
  await button(s.checks,'Open mortgage case '+s.reference).click();
  const {report}=await readMortgageCase(page,s.checks,s.base);
  assert.equal(report.endorsements.outstandingCount,1);assert.equal(report.endorsements.items.length,2);
  assert.equal(report.currentCheck.sha256,s.current.sha256);
  const active=endorsementCard(s.endorsements,owner),closed=endorsementCard(s.endorsements,trustee);
  await active.getByText(/^Outstanding · Lender instruction/).waitFor();
  await closed.getByText(/^Withdrawn · Lender instruction/).waitFor();
  const retained=await closed.innerText();for(const v of [trustee.source,reason,'Corrected lender letter page 5'])assert.ok(retained.includes(v));
  assert.equal(await button(closed,'Withdraw requirement').count(),0);
  const handoff=page.getByRole('region',{name:'Current claim handoff',exact:true});
  await button(handoff,'Open claim handoff').click();
  const included=handoff.getByRole('region',{name:'Mortgage cases in handoff',exact:true});
  await included.locator('summary').filter({hasText:s.reference}).click();
  await included.getByText('Outstanding endorsements · 1',{exact:true}).waitFor();
  for(const reference of [owner.reference,trustee.reference])assert.ok((await included.innerText()).includes(reference));
  console.log('P7IH signed-in Chromium recorded two required endorsements for identically named payees with different identities and lender instructions, withdrew just the trustee requirement with a dated correction, and reopened the remaining owner requirement without changing the held check.');
}
