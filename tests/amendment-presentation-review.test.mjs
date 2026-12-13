import test from 'node:test';
import assert from 'node:assert/strict';
import {amendmentReviewCommand,validPresentationReview} from '../src/lib/customer-amendments.mjs';
const sha='a'.repeat(64),reviewSha='b'.repeat(64);
const priced={revision:2,sha256:sha,preparedBy:'estimator',actor:'estimator',status:'draft',pricing:{totals:{netChangeCents:'2000'}}};
test('only a different reviewer can approve or return the exact priced draft',()=>{
  assert.throws(()=>amendmentReviewCommand(priced,'estimator','approve','Review done'));
  assert.throws(()=>amendmentReviewCommand({...priced,pricing:null},'owner','return','Check dates'));
  assert.throws(()=>amendmentReviewCommand(priced,'owner','approve',' '));
  assert.deepEqual(amendmentReviewCommand(priced,'owner','return',' Clarify deck price '),
    {action:'return',expectedRevision:2,expectedSha256:sha,note:'Clarify deck price'});
});
test('retained review matches the original price revision, checksum, decision and independent actor',()=>{
  const approval={...priced,revision:3,sha256:reviewSha,previousSha256:sha,status:'approved_for_presentation',action:'review',actor:'controller',
    review:{decision:'approve',note:'Checked quantities',reviewedRevision:2,reviewedSha256:sha,reviewedBy:'controller',reviewedAt:'2026-11-21T11:30:00Z'}};
  assert.equal(validPresentationReview(approval),true);
  assert.equal(validPresentationReview({...approval,status:'returned',review:{...approval.review,decision:'return'}}),true);
  for(const patch of [{preparedBy:'controller'},{status:'draft'},{previousSha256:reviewSha},{revision:4}])
    assert.equal(validPresentationReview({...approval,...patch}),false);
  assert.equal(validPresentationReview({...priced,revision:4,review:null}),true);
});
