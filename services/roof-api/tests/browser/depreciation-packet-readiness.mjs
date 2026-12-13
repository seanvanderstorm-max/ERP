import assert from 'node:assert/strict';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {createDepreciationPacket,reviseDepreciationPacket} from './depreciation-packet-fixture.mjs';
import {readReviewFile,reviewPanel,reviewRequest} from './depreciation-review-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyPacketReadiness(page,fixture){
  const file=await createDepreciationPacket(page,fixture,{withExtra:true});
  const writer=reviewPanel(file.area);
  await writer.getByText(/Awaiting independent review/).waitFor();
  assert.equal(await button(writer,'Accept depreciation packet').isEnabled({timeout:500}).catch(()=>false),false);
  await withClaimReviewer(page,fixture,async reviewer=>{
    const {review,report}=await readReviewFile(reviewer,file.base);
    assert.equal(report.packetReview.canAccept,false);assert.equal(report.packetReview.canReturn,true);
    await review.getByText(/Completion certificate/).first().waitFor();
    const returned=await reviewRequest(reviewer,file.base,review,'return','Attach the dated completion certificate before filing.');
    assert.equal(returned.data.packet.sha256,file.event.sha256);
    assert.notEqual(returned.actor,file.event.actor);
    await readReviewFile(page,file.base,{refresh:true});
    await writer.getByText(/Returned for correction/).first().waitFor();
    const fixed=await reviseDepreciationPacket(page,file,{amount:'650.25',reason:'Added the dated certificate requested by the reviewer.',attachExtra:true});
    const current=await readReviewFile(reviewer,file.base,{refresh:true});
    assert.equal(current.report.packetReview.status,'awaiting_review');assert.ok(current.report.packetReview.canAccept);
    const accepted=await reviewRequest(reviewer,file.base,review,'accept','Both selected completion sources support the requested amount.');
    assert.equal(accepted.data.packet.sha256,fixed.sha256);
    await review.getByText(/Accepted for filing/).first().waitFor();
    await readReviewFile(page,file.base,{refresh:true});
    const revised=await reviseDepreciationPacket(page,file,{amount:'625.25',reason:'Issued corrected total for a $25 line adjustment.'});
    const final=await readReviewFile(reviewer,file.base,{refresh:true});
    assert.equal(final.report.packetReview.status,'awaiting_review');
    assert.equal(final.report.packetReview.packet.sha256,revised.sha256);
    assert.equal(final.report.file.packetReviews.items.length,2);
    const decisions=final.report.file.packetReviews.items.map(i=>[i.packet.sha256,i.decision]);
    assert.deepEqual(decisions,[[file.event.sha256,'return'],[fixed.sha256,'accept']]);
    await review.getByText(/Awaiting independent review/).first().waitFor();
  });
  console.log('P7IW signed-in Chromium returned a packet missing required proof, independently accepted the corrected exact version, then verified that a later price edit needed a fresh review and preserved both earlier decisions.');
}
