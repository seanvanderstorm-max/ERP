import assert from 'node:assert/strict';
import {createVerifiedCustomerSignature} from './amendment-signature-fixture.mjs';
import {separateProposal} from './amendment-customer-responses.mjs';
import {reportEditionSubmission,recordDecision} from './supplement-line-allocations.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

async function readReconciliation(page,state){
  const region=state.area.getByRole('region',{name:'Amendment authority reconciliation',exact:true});
  const path=state.path+'/authority-reconciliation';
  const [r]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),
    region.getByRole('button',{name:/^(Open|Refresh) authority reconciliation$/}).click()
  ]);
  assert.equal(r.status(),200,await r.text());
  return {region,data:await r.json()};
}
export async function verifyAuthorityReconciliation(page,fixture){
  const state=await createVerifiedCustomerSignature(page,fixture),unsigned=await separateProposal(page,fixture,state);
  const observed=await reportEditionSubmission(page,fixture,state.supplement);
  const determination=await recordDecision(page,observed.register,observed.path,1,'18.00');
  const handoff=page.getByRole('region',{name:'Current claim handoff',exact:true});
  async function handoffSnapshot(label){
    const [r]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/v1/claims/'+fixture.claim.id+'/handoff'),
      button(handoff,label).click()
    ]);
    assert.equal(r.status(),200,await r.text());return r.json();
  }
  const originalHandoff=await handoffSnapshot('Open claim handoff');
  assert.equal(originalHandoff.report.authorityReconciliation.handoff.carrierApprovedOutsideSignedBasisCents,'1800');
  const jump=handoff.getByRole('link',{name:'Review amendment authority',exact:true});
  await jump.click();
  async function check(matched,unmatched){
    const {region,data}=await readReconciliation(page,state);
    assert.equal(data.totals.proposedCents,'4400');assert.equal(data.totals.carrierApprovedCents,'1800');assert.equal(data.totals.customerSignedCents,'3500');
    assert.equal(data.handoff.billingAuthorizedChangeCents,'3500');assert.equal(data.handoff.wipAuthorizedChangeCents,'3500');
    assert.equal(data.handoff.carrierApprovedOutsideSignedBasisCents,unmatched);assert.equal(data.handoff.financialEffect,'none');
    assert.equal(data.carrierSources.length,1);
    const source=data.carrierSources[0];
    assert.deepEqual(new Set(source.amendmentIds),new Set([state.draft.amendmentId,unsigned.draft.amendmentId]));
    assert.equal(source.determination.sha256,determination.sha256);
    assert.equal(source.matchedCarrierApprovalCents,matched);assert.equal(source.unmatchedCarrierApprovalCents,unmatched);
    for(const [amendment,amount] of [[state,'$35.00'],[unsigned,'$9.00']]){
      const article=region.getByRole('article',{name:'Reconciled amendment '+amendment.title,exact:true});
      await article.getByText(amount,{exact:false}).first().waitFor();
    }
    const carrier=region.getByRole('article',{name:'Carrier source '+state.supplement.title,exact:true});
    assert.equal(await carrier.count(),1);await carrier.getByText(/\$18\.00/).first().waitFor();
    return region;
  }
  await check('0','1800');
  await button(observed.register,'Open line allocations').click();
  const split=observed.register.getByRole('region',{name:'Carrier determination line allocations',exact:true});
  await button(split,'Prepare line allocations').click();
  for(const [code,approved,denied,unresolved] of [['RF','12.00','8.00','0.00'],['FLASH','6.00','0.00','9.00']]){
    for(const [field,amount] of Object.entries({Approved:approved,Denied:denied,Unresolved:unresolved})){
      await split.getByLabel(field+' '+code,{exact:true}).fill(amount);
    }
  }
  await split.getByLabel('Allocation evidence note').fill('Carrier approval itemizes both source lines separately.');
  await savedCommand(page,observed.path+'/line-allocations',()=>button(split,'Save line allocations').click());
  const region=await check('1200','600');
  const amendedHandoff=await handoffSnapshot('Refresh claim handoff');
  assert.notEqual(amendedHandoff.snapshotSha256,originalHandoff.snapshotSha256);
  assert.equal(amendedHandoff.report.authorityReconciliation.handoff.carrierApprovedOutsideSignedBasisCents,'600');
  assert.equal(amendedHandoff.report.authorityReconciliation.handoff.billingAuthorizedChangeCents,'3500');
  const displayed=handoff.getByRole('region',{name:'Reviewed amendment authority handoff',exact:true});
  await Promise.race([displayed.waitFor(),handoff.getByRole('alert').waitFor()]);
  assert.equal(await handoff.getByRole('alert').count(),0,await handoff.innerText());
  for(const [label,amount] of [['Billing authorized change','$35.00'],['WIP authorized change','$35.00'],['Carrier approval outside demonstrated signed scope','$6.00']]){
    const value=displayed.getByText(label,{exact:true}).locator('xpath=following-sibling::dd[1]');
    await value.waitFor();assert.equal(await value.innerText(),amount);
  }
  const [file]=await Promise.all([page.waitForEvent('download'),button(handoff,'Download reviewed handoff').click()]);
  const chunks=[];for await(const chunk of await file.createReadStream())chunks.push(chunk);
  const exported=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  assert.equal(exported.snapshotSha256,amendedHandoff.snapshotSha256);
  assert.deepEqual(exported.report.authorityReconciliation,amendedHandoff.report.authorityReconciliation);
  await button(region,'Open reconciled amendment '+state.title).click();
  const detail=state.area.getByRole('region',{name:'Customer amendment detail',exact:true});
  await detail.getByRole('heading',{name:state.title,exact:true}).waitFor();
  console.log('P7IE signed-in Chromium reconciled two proposed changes totaling $44 against one shared $18 carrier decision and $35 of signed customer authority. Itemized evidence matched exactly $12, leaving $6 outside signed scope while the billing and WIP authority stayed $35.');
}
