import assert from 'node:assert/strict';
import {withScope} from '../../dist/src/db/scope.js';
import {createPresentationReceipt,openPresentationReceipts,saveReceipt} from './amendment-receipt-fixture.mjs';
import {openAmendments} from './customer-amendment-fixture.mjs';
import {inspectAmendment} from './amendment-review-fixture.mjs';
import {reopenSavedClaim} from './scope-source-entry.mjs';

export async function verifyPresentationReceipts(page,fixture){
  const counts=()=>withScope(fixture.db.pool,fixture.ctx,async db=>(await db.query(
    'select (select count(*) from roof_ops.delivery_outbox) as sends, (select count(*) from roof_ops.cash_record) as cash, (select count(*) from roof_ops.cash_shadow_journal) as journals'
  )).rows[0],true);
  const before=await counts(),state=await createPresentationReceipt(page,fixture);
  const copy=await saveReceipt(page,state,state.receipts,{recipient:'Casey Rivera',channel:'in_person',reference:'Synthetic office handover log 1046'});
  assert.equal(copy.revision,2);assert.notEqual(copy.sha256,state.receipt.sha256);
  await reopenSavedClaim(page);
  const area=await openAmendments(page);
  const {latest}=await inspectAmendment(page,area,state);
  assert.equal(latest.sha256,state.approval.sha256);
  const receipts=await openPresentationReceipts(area);
  for(const event of [state.receipt,copy]){
    const article=receipts.getByRole('article',{name:'Presentation receipt '+event.revision,exact:true});
    await article.getByText('Pending customer decision',{exact:false}).waitFor();
    const text=await article.innerText();
    for(const value of [event.recipientName,event.intendedSigner,event.presentedDate,event.sourceReference,state.edition.contentSha256]){
      assert.ok(text.includes(value),value+' missing from presentation receipt '+event.revision);
    }
  }
  assert.deepEqual(await counts(),before);
  console.log('P7HZ signed-in Chromium recorded delivery of a single verified customer edition by email and in person to two named recipients, reopened each dated receipt with its intended signer and content checksum, and confirmed that neither report accepted the change, sent a message or posted cash.');
}
