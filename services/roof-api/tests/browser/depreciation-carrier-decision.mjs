import assert from 'node:assert/strict';
import {fileAcceptedPacket} from './depreciation-filing-fixture.mjs';
import {recordDepreciationDecision} from './depreciation-decision-fixture.mjs';
import {readReviewFile} from './depreciation-review-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyDepreciationDecision(page,fixture){
  const file=await fileAcceptedPacket(page,fixture);
  const first=await recordDepreciationDecision(page,file,{ref:'CARR-DEC-4A',approved:'150.00',approval:'Completion proof approved.',denied:'100.00',denial:'Permit cost excluded.'});
  const second=await recordDepreciationDecision(page,file,{ref:'CARR-DEC-4B',approved:'250.25',approval:'Additional release on the remeasured items.',denied:'0.00'});
  const {report}=await readReviewFile(page,file.base,{refresh:true});
  const totals=r=>[r.requestedCents,r.approvedCents,r.deniedCents,r.outstandingCents];
  assert.deepEqual(totals(report.carrierDecisions.current),['65025','40025','10000','15000']);
  const balance=first.panel.getByRole('region',{name:'Current filing decision balance',exact:true});
  const values=await balance.innerText();
  for(const amount of ['$650.25','$400.25','$100.00','$150.00'])assert.ok(values.includes(amount),amount);
  await button(second.article,'Void carrier decision').click();
  await second.article.getByLabel('Decision void reason',{exact:true}).fill('Carrier identified the second approval as belonging to a different filing.');
  await second.article.getByLabel('Decision void source',{exact:true}).fill('Carrier correction CC-18');
  await savedCommand(page,file.base,()=>button(second.article,'Confirm decision void').click());
  const {report:adjusted}=await readReviewFile(page,file.base,{refresh:true});
  assert.deepEqual(totals(adjusted.carrierDecisions.current),['65025','15000','10000','40025']);
  assert.equal(adjusted.carrierDecisions.items.length,2);
  assert.ok(JSON.stringify(adjusted.carrierDecisions.items).includes(first.event.sha256));
  assert.ok(JSON.stringify(adjusted.carrierDecisions.items).includes(second.event.sha256));
  await first.article.getByText(/Permit cost excluded/).waitFor();
  await second.article.getByText(/CC-18/).waitFor();
  console.log('P7JA signed-in Chromium reconciled two partial carrier decisions against one filed request, kept approved, denied and outstanding cents separate, then voided the second decision and restored only its amount with both sources retained.');
}
