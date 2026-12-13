import assert from 'node:assert/strict';
import {fileAcceptedPacket} from './depreciation-filing-fixture.mjs';
import {enterCarrierStatement} from './depreciation-file-fixture.mjs';
import {recordDepreciationDecision} from './depreciation-decision-fixture.mjs';
import {verifiedExternalApplication} from './collection-application-fixture.mjs';
import {readReviewFile} from './depreciation-review-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyRecoverabilityReview(page,fixture){
  const f=await fileAcceptedPacket(page,fixture);
  const decision=await recordDepreciationDecision(page,f,{ref:'CARRIER-DEC-33',approved:'150.00',approval:'Carrier approved one portion of the claim.',denied:'0.00'});
  const a=await verifiedExternalApplication(page,fixture);
  const match=f.area.getByRole('region',{name:'Depreciation receipt matches',exact:true});
  await match.getByRole('combobox',{name:'Carrier approval to match',exact:true}).selectOption(decision.event.id);
  await button(match,'Browse receipt applications').click();
  await match.getByRole('combobox',{name:'Receipt application to match',exact:true}).selectOption(a.id);
  await match.getByLabel('Receipt match amount',{exact:true}).fill('65.00');
  await match.getByLabel('Receipt match source',{exact:true}).fill('Workpaper B attached to corrected carrier statement.');
  await savedCommand(page,f.base,()=>button(match,'Save depreciation receipt match').click());
  const lower=await enterCarrierStatement(page,fixture,{revision:2,cap:'50.00',reference:'REVISED-RECOVERABLE-2'});
  const panel=f.area.getByRole('region',{name:'Revised carrier recoverability',exact:true});
  const compare=async version=>{
    await button(panel,'Browse recoverability statements').click();
    await panel.getByRole('combobox',{name:'Statement revision to reconcile',exact:true}).selectOption(String(version));
    const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===f.base+'/recoverability'),
      button(panel,'Compare recoverable maximum').click()]);
    assert.equal(r.status(),200,await r.text());return (await r.json()).report;
  };
  const decreased=await compare(2);
  const row=decreased.current;
  assert.equal(row.requestedOverCents,'60025');assert.equal(row.approvedOverCents,'10000');
  assert.equal(row.matchedOverCents,'1500');assert.equal(decreased.distinctMatchedOverCents,'1500');
  const current=panel.getByRole('region',{name:'Current recoverability comparison',exact:true});
  await current.getByText(/Matched over maximum \$15\.00/).first().waitFor();
  await panel.getByLabel('Recoverability review note',{exact:true}).fill('Office reviewed the revised $50 ceiling and matched funds.');
  const {event}=await savedCommand(page,f.base,()=>button(panel,'Save recoverability review').click());
  await enterCarrierStatement(page,fixture,{revision:3,cap:null,reference:'REVISED-RECOVERABLE-3'});
  await readReviewFile(page,f.base,{refresh:true});
  const unstated=await compare(3);assert.equal(unstated.selectedMaximumCents,null);assert.equal(unstated.current.matchedOverCents,null);
  await enterCarrierStatement(page,fixture,{revision:4,cap:'0.00',reference:'REVISED-RECOVERABLE-4'});
  const {report:history}=await readReviewFile(page,f.base,{refresh:true});
  const zero=await compare(4);assert.equal(zero.selectedMaximumCents,'0');assert.equal(zero.current.matchedOverCents,'6500');
  const retained=history.file.recoverabilityReviews.items.find(i=>i.event.sha256===event.sha256);
  assert.equal(retained.report.selectedStatement.sha256,lower.sha256);assert.equal(retained.report.current.matchedOverCents,'1500');
  assert.equal(history.file.recoverableMaximumCents,'87525');
  await panel.getByRole('article',{name:'Recoverability review '+event.revision,exact:true}).waitFor();
  console.log('P7JC signed-in Chromium compared a revised $50 ceiling with $650.25 filed, $150 approved and $65 matched, saved its $15 matched overage, and distinguished later unstated and zero ceilings while preserving the original $875.25 basis.');
}
