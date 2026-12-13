import assert from 'node:assert/strict';
import {fileAcceptedPacket} from './depreciation-filing-fixture.mjs';
import {readReviewFile} from './depreciation-review-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyFilingReceipt(page,fixture){
  const s=await fileAcceptedPacket(page,fixture,{newerDraft:true});
  assert.equal(s.filing.data.packet.sha256,s.event.sha256);assert.equal(s.filing.data.review.sha256,s.accepted.sha256);
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===s.base+'/packets/1'),
    button(s.article,'Open filed packet').click()]);
  const {packet}=await r.json();assert.equal(packet.totalRequestedCents,'65025');assert.equal(packet.event.sha256,s.event.sha256);
  const source=s.filings.getByRole('region',{name:'Packet for filing '+s.reference,exact:true});
  await source.getByText(/Total requested \$650\.25/).waitFor();
  assert.equal(await source.getByText(/\$600\.25/).count(),0);
  await button(s.article,'Void filing receipt').click();
  await s.article.getByLabel('Filing void reason',{exact:true}).fill('Carrier identified this portal observation as a duplicate.');
  await s.article.getByLabel('Filing void source',{exact:true}).fill('Carrier message 72');
  const {event:voided}=await savedCommand(page,s.base,()=>button(s.article,'Confirm filing void').click());
  const {report}=await readReviewFile(page,s.base,{refresh:true});
  assert.equal(report.filings.current,null);assert.equal(report.filings.items.length,1);
  assert.equal(report.filings.items[0].status,'voided');
  assert.ok(JSON.stringify(report.filings.items[0]).includes(voided.sha256));
  assert.equal(report.requestPackets.latest.event.sha256,s.revised.sha256);
  assert.deepEqual(report.filingCandidates.map(c=>c.packetVersion),[1]);
  await s.article.getByText(/Carrier message 72/).waitFor();
  console.log('P7IX signed-in Chromium recorded the actual filing of an earlier accepted packet, reopened its exact $650.25 edition after a $600.25 draft, and voided the duplicate observation while preserving its carrier reference and review.');
}
