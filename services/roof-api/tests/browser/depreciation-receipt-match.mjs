import assert from 'node:assert/strict';
import {fileAcceptedPacket} from './depreciation-filing-fixture.mjs';
import {recordDepreciationDecision} from './depreciation-decision-fixture.mjs';
import {verifiedExternalApplication} from './collection-application-fixture.mjs';
import {readReviewFile} from './depreciation-review-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyDecisionReceiptMatch(page,fixture){
  const file=await fileAcceptedPacket(page,fixture);
  const first=await recordDepreciationDecision(page,file,{ref:'DEC-90A',approved:'150.00',approval:'Roof scope verified.',denied:'0.00'});
  const second=await recordDepreciationDecision(page,file,{ref:'DEC-90B',approved:'100.00',approval:'Second roof line approved.',denied:'0.00'});
  const source=await verifiedExternalApplication(page,fixture);
  const panel=file.area.getByRole('region',{name:'Depreciation receipt matches',exact:true});
  async function choose(row){
    await panel.getByRole('combobox',{name:'Carrier approval to match',exact:true}).selectOption(row.event.id);
    await panel.getByRole('combobox',{name:'Application source',exact:true}).selectOption('external');
    const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname.endsWith('/collection-applications/candidates')),
      button(panel,'Browse receipt applications').click()]);
    assert.equal(r.status(),200,await r.text());
    await panel.getByRole('combobox',{name:'Receipt application to match',exact:true}).selectOption(source.id);
    return (await r.json()).items.find(c=>c.source.sourceId===source.id);
  }
  let candidate=await choose(first);
  assert.equal(candidate.availableCents,'9000');assert.equal(candidate.receiptCents,'17500');
  assert.equal(candidate.bankClearanceVerified,false);
  await panel.getByLabel('Receipt match amount',{exact:true}).fill('65.00');
  await panel.getByLabel('Receipt match source',{exact:true}).fill('Statement match detail A');
  const {event:one}=await savedCommand(page,file.base,()=>button(panel,'Save depreciation receipt match').click());
  candidate=await choose(second);assert.equal(candidate.availableCents,'2500');
  await panel.getByText(/Available application \$25\.00/).waitFor();
  await panel.getByLabel('Receipt match amount',{exact:true}).fill('25.01');
  await panel.getByLabel('Receipt match source',{exact:true}).fill('Statement match detail B');
  await button(panel,'Save depreciation receipt match').click();
  await panel.getByText('Enter a positive match within both the remaining carrier approval and the available receipt application.',{exact:true}).waitFor();
  await panel.getByLabel('Receipt match amount',{exact:true}).fill('25.00');
  const {event:two}=await savedCommand(page,file.base,()=>button(panel,'Save depreciation receipt match').click());
  const {report}=await readReviewFile(page,file.base,{refresh:true});
  const balances=report.receiptMatches.byDecision;
  assert.equal(balances.find(b=>b.decisionId===first.event.id).remainingCents,'8500');
  assert.equal(balances.find(b=>b.decisionId===second.event.id).remainingCents,'7500');
  assert.equal(report.receiptMatches.items.length,2);
  for(const digest of [one.sha256,two.sha256,source.event.sha256])assert.ok(JSON.stringify(report.receiptMatches.items).includes(digest));
  const linked=panel.getByRole('article',{name:'Receipt match '+source.ref+' DEC-90B',exact:true});
  await button(linked,'Void depreciation receipt match').click();
  await linked.getByLabel('Receipt match void reason',{exact:true}).fill('Controller corrected the approval linked to these last applied dollars.');
  await linked.getByLabel('Receipt match void source',{exact:true}).fill('Reconciliation workpaper 49');
  await savedCommand(page,file.base,()=>button(linked,'Confirm receipt match void').click());
  const released=await choose(second);assert.equal(released.availableCents,'2500');
  await panel.getByText(/Available application \$25\.00/).waitFor();
  await panel.getByText(/Selected approval remaining \$100\.00/).waitFor();
  console.log('P7JB signed-in Chromium independently verified a $90 invoice application from a $175 receipt, matched $65 and $25 across carrier approvals, stopped an attempted extra cent, and recovered only $25 when the second link was voided.');
}
