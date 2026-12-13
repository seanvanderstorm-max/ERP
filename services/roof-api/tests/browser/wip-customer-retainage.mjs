import assert from 'node:assert/strict';
import {makeReconciledBilling,externalProof} from './wip-billing-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyCustomerRetainage(page,fixture){
  const locator='Page 1, section 5',wording='Hold ten percent of gross progress billings as customer retainage. Gross billed amounts already include this hold.';
  const billing=await makeReconciledBilling(page,{...fixture,additionalSignedTerms:locator+' '+wording});
  const {area,cutoff}=billing,path=billing.path+'/retainage';
  const retain=area.getByRole('region',{name:'Customer retainage treatment',exact:true});
  await readOnClick(page,path,button(retain,'Open customer retainage treatment'));
  const save=button(retain,'Save customer retainage treatment'),form=save.locator('xpath=ancestor::form[1]');
  async function certificate({amount,reference,revisionReason}){
    await form.getByRole('combobox',{name:'Contract retainage treatment',exact:true}).selectOption('included_in_gross');
    await form.getByLabel('Retainage clause location',{exact:true}).fill(locator);
    await form.getByRole('textbox',{name:'Retainage contract wording',exact:true}).fill(wording);
    await form.getByRole('checkbox',{name:'Compare a dated retainage certificate',exact:true}).check();
    for(const [label,value] of [['Retainage certificate reference',reference],['Retainage certificate date',cutoff],['Certificate held amount',amount]])
      await form.getByLabel(label,{exact:true}).fill(value);
    const digest=await externalProof(form,reference+' shows a customer retainage balance of '+amount+' on '+cutoff+'.');
    if(revisionReason)await form.getByLabel('Retainage treatment revision reason',{exact:true}).fill(revisionReason);
    const {event}=await savedCommand(page,path,()=>save.click());
    await retain.getByRole('article',{name:'Retainage treatment edition '+event.revision,exact:true}).getByText(event.sha256,{exact:true}).waitFor();
    return {event,digest};
  }
  const first=await certificate({amount:'3000.00',reference:'Owner certificate RC-170'});
  const {amounts}=first.event;
  assert.deepEqual([amounts.grossBilledCents,amounts.retainedIncludedCents,amounts.billedExcludingRetainageCents,amounts.retainageAddedCents,amounts.certificateDifferenceCents],
    ['3500000','350000','3150000','0','50000']);
  assert.ok(first.event.exceptions.includes('certificate_difference'));
  const second=await certificate({amount:'3500.00',reference:'Corrected owner certificate RC-171',revisionReason:'Owner reissued the certificate with the $500 hold previously omitted.'});
  assert.equal(second.event.amounts.certificateDifferenceCents,'0');
  assert.equal(second.event.amounts.grossBilledCents,'3500000');assert.equal(second.event.amounts.retainageAddedCents,'0');
  await retain.getByLabel('Retainage treatment edition',{exact:true}).fill(String(first.event.revision));
  const retained=await readOnClick(page,path+'/revisions/'+first.event.revision,button(retain,'Open historical retainage treatment'));
  assert.equal(retained.event.sha256,first.event.sha256);
  const historical=retain.getByRole('region',{name:'Historical customer retainage treatment',exact:true});
  await historical.getByText(first.digest,{exact:true}).waitFor();
  const original=await readOnClick(page,billing.path+'/revisions/'+billing.event.revision,button(historical,'Open retainage billing source'));
  assert.equal(original.event.sha256,billing.event.sha256);
  const work=billing.setup.work;
  const contract=await readOnClick(page,work.base+'/revisions/'+work.accepted.revision,button(historical,'Open retainage contract source'));
  assert.equal(contract.base.evidence.sha256,work.copy.version.sha256);
  console.log('P7KL signed-in Chromium traced $3,500 of customer retainage within $35,000 gross billed to its signed contract clause and billing evidence. A corrected certificate cleared the $500 discrepancy while the original $3,000 certificate and reconciliation stayed available.');
}
