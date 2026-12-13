import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimCommand} from '../src/claims/service.js';
import {withScope} from '../src/db/scope.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {evidenceCommand} from '../src/supplement-evidence/service.js';
import {supplementCommand} from '../src/supplements/service.js';
import {manualPackageFixture} from './helpers/manual-package-fixture.js';

test('the carrier cover sheet exposes only its approved printable fields and stops printing when the edition or evidence changes',async()=>{
  const f=await manualPackageFixture();
  try {
    const cover=(revision:number,actor='reader')=>f.getPackage('/package-editions/'+revision+'/cover-sheet',actor);
    const effects=()=>withScope(f.db.pool,f.writer,async c=>(await c.query(`SELECT
      (SELECT count(*) FROM roof_ops.supplement_package_submission) submissions,(SELECT count(*) FROM roof_ops.delivery_outbox) deliveries,
      (SELECT count(*) FROM roof_ops.contract) contracts,(SELECT count(*) FROM roof_ops.billing_record) billing,
      (SELECT count(*) FROM roof_ops.cash_record) cash,(SELECT count(*) FROM roof_ops.ar_shadow_journal) ar,
      (SELECT count(*) FROM roof_ops.cash_shadow_journal) cash_journal`)).rows[0]);
    const before=await effects();
    const unknown=await cover(1);
    assert.equal(unknown.statusCode,404,unknown.body);
    const first=await f.prepare();
    const notReviewed=await cover(first.revision);
    assert.equal(notReviewed.statusCode,409,notReviewed.body);
    await f.review(first,'return');
    const returned=await cover(first.revision);
    assert.equal(returned.statusCode,409,returned.body);

    const privateClaim='private-adjuster-contact-063',privateNotes='private-supplement-note-143',internalDescription='private-estimator-material-095';
    const privateItem='private-inspection-photo-311',internalPhotoNotes='private-photo-custody-180';
    const privateEditionNote='private-edition-reason-218',privateReviewReason='private-review-handoff-950';
    const privateResponse='681132614837292';
    await claimCommand(f.db.pool,f.writer,'update',{data:{...f.claimData,adjusterContact:privateClaim}},randomUUID(),f.claim.id,f.claim.revision);
    const sources=await f.getPackage('','writer');
    const publicData={...sources.json().data,title:'Façade flashing',reference:'SUP-42',requestedCents:'999999999999999',responseCents:privateResponse,
      notes:privateNotes,description:internalDescription};
    const revised=await supplementCommand(f.db.pool,f.writer,'update',{data:publicData},randomUUID(),f.supplement.id,sources.json().revision);
    const evidenceData={title:privateItem,notes:internalPhotoNotes,category:'Internal photos',status:'obtained',dueDate:''};
    const item=(await evidenceCommand(f.db.pool,f.writer,'create',{supplementId:f.supplement.id,supplementRevision:revised.result.record.revision,
      data:evidenceData},randomUUID())).result.record;
    const preview=(await f.getPackage('/package-preview')).json();
    const prepared=await f.postPackage('/package-editions',{expectedRevision:first.revision,expectedSha256:first.sha256,
      sourceSha256:preview.sourceSha256,note:privateEditionNote});
    assert.equal(prepared.statusCode,201,prepared.body);
    const edition=prepared.json().edition;
    assert.equal((await cover(edition.revision)).statusCode,409);
    const review=await f.postPackage('/package-reviews',{editionId:edition.id,editionRevision:edition.revision,editionSha256:edition.sha256,
      sourceSha256:edition.sourceSha256,decision:'approve',reason:privateReviewReason},randomUUID(),'reviewer');
    assert.equal(review.statusCode,201,review.body);
    const approved=review.json().event;
    const expected={carrier:f.claimData.carrier,claimReference:f.claimData.claimReference,supplementTitle:publicData.title,
      supplementReference:publicData.reference,jobNumber:f.job.number,editionNumber:edition.revision,requestedCents:'999999999999999',currency:'USD'};
    const rendered=await cover(edition.revision);
    assert.equal(rendered.statusCode,200,rendered.body);
    assert.deepEqual(rendered.json(),{coverSheet:expected,sha256:proposalHash(expected),binding:{supplementId:f.supplement.id,
      editionId:edition.id,editionRevision:edition.revision,editionSha256:edition.sha256,reviewId:approved.id,
      reviewSha256:approved.sha256,sourceSha256:edition.sourceSha256}});
    for(const confidential of [privateClaim,privateNotes,internalDescription,privateItem,internalPhotoNotes,privateEditionNote,privateReviewReason,
      privateResponse,f.writer.subject,f.reviewer.subject,item.id]){
      assert.ok(!rendered.body.includes(confidential),'Carrier response leaked '+confidential);
    }
    assert.deepEqual((await cover(edition.revision)).rawPayload,rendered.rawPayload);
    const notInBranch=await cover(edition.revision,'offsite');
    assert.ok([403,404].includes(notInBranch.statusCode),notInBranch.body);
    const older=await cover(first.revision);
    assert.equal(older.statusCode,409,older.body);

    await evidenceCommand(f.db.pool,f.writer,'update',{data:{...evidenceData,notes:'Corrected internal evidence metadata'}},randomUUID(),item.id,item.revision);
    const stale=await cover(edition.revision);
    assert.equal(stale.statusCode,409,stale.body);
    const original=await f.getPackage('/package-editions/'+edition.revision);
    assert.equal(original.statusCode,200,original.body);
    assert.equal(original.json().edition.report.evidence.items[0].notes,internalPhotoNotes);
    assert.equal(original.json().edition.sha256,edition.sha256);
    await supplementCommand(f.db.pool,f.writer,'update',{data:{...publicData,requestedCents:'0'}},randomUUID(),f.supplement.id,revised.result.record.revision);
    const zero=await f.prepare();
    const zeroReview=await f.review(zero,'approve');
    const zeroSheet=await cover(zero.revision);
    assert.equal(zeroSheet.statusCode,200,zeroSheet.body);
    const printedZero={...expected,editionNumber:zero.revision,requestedCents:'0'};
    assert.deepEqual(zeroSheet.json().coverSheet,printedZero);
    assert.equal(zeroSheet.json().sha256,proposalHash(printedZero));
    assert.equal(zeroSheet.json().binding.reviewSha256,zeroReview.sha256);
    assert.equal((await cover(edition.revision)).statusCode,409);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'supplements:read') WHERE id=$1",[f.writer.subject]);
    assert.equal((await cover(zero.revision,'writer')).statusCode,403);
    assert.deepEqual(await effects(),before);
  } finally {await f.close();}
});
