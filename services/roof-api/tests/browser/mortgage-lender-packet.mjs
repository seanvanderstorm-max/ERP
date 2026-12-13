import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {withScope} from '../../dist/src/db/scope.js';
import {createLenderPacket} from './mortgage-packet-fixture.mjs';
import {completeLenderDocument} from './mortgage-document-fixture.mjs';
import {readMortgageCase} from './mortgage-case-fixture.mjs';
import {sampleSignedFile} from './sample-signed-file.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyLenderPacket(page,fixture){
  const countSends=()=>withScope(fixture.db.pool,fixture.ctx,async db=>(await db.query(
    'select (select count(*) from roof_ops.delivery_outbox) as queued, (select count(*) from roof_ops.synthetic_delivery_effect) as delivered'
  )).rows[0],true);
  const initial=await countSends(),s=await createLenderPacket(page,fixture);
  const later=await sampleSignedFile(page,fixture,'replacement-invoice','Synthetic revised invoice after the lender delivery.',s.doc);
  await completeLenderDocument(page,s,s.inspection,fixture.claim.data.lossDate,{reference:'New field inspection F-19'});
  await button(s.checks,'Back to check register').click();await button(s.checks,'Browse mortgage cases').click();
  await button(s.checks,'Open mortgage case '+s.reference).click();
  const {report}=await readMortgageCase(page,s.checks,s.base);
  const packet=report.packets.items.find(p=>p.packetId===s.packet.id);
  assert.equal(packet.status,'recorded');
  assert.deepEqual(new Set(packet.documents.map(d=>d.itemId)),new Set([s.invoice.id,s.waiver.id]));
  const invoice=packet.documents.find(i=>i.itemId===s.invoice.id),waiver=packet.documents.find(i=>i.itemId===s.waiver.id);
  assert.equal(invoice.completion.sha256,s.first.sha256);assert.equal(invoice.evidence.versionId,s.doc.version.id);
  assert.notEqual(invoice.evidence.versionId,later.version.id);assert.equal(waiver.completion.sha256,s.second.sha256);
  await s.article.getByText(s.invoice.name,{exact:false}).first().waitFor();
  assert.equal(await s.article.getByText(s.inspection.name,{exact:false}).count(),0);
  const invoiceRow=s.article.getByRole('listitem').filter({has:page.getByText(s.invoice.name,{exact:true})});
  await invoiceRow.locator('summary').click();
  const [file]=await Promise.all([page.waitForEvent('download'),button(invoiceRow,'Download delivered document version').click()]);
  const hash=createHash('sha256');for await(const chunk of await file.createReadStream())hash.update(chunk);
  assert.equal(hash.digest('hex'),s.doc.version.sha256);
  await button(s.article,'Void delivery observation').click();
  await s.article.getByLabel('Void reason',{exact:true}).fill('The lender withdrew the original delivery confirmation.');
  await s.article.getByLabel('Void source reference',{exact:true}).fill('Lender correction LC-19');
  await savedCommand(page,s.base,()=>button(s.article,'Save voided delivery observation').click());
  const closed=(await readMortgageCase(page,s.checks,s.base)).report.packets.items.find(p=>p.packetId===s.packet.id);
  assert.equal(closed.status,'voided');assert.deepEqual(closed.documents,packet.documents);
  await s.article.getByText(/Lender correction LC-19/).waitFor();
  assert.deepEqual(await countSends(),initial);
  console.log('P7IK signed-in Chromium recorded delivery of exactly two completed documents, reopened the original invoice version after a replacement and a third completion, and preserved the recorded packet and evidence when its delivery observation was voided. No outbound delivery was created.');
}
