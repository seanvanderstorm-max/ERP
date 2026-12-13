import test from 'node:test';
import assert from 'node:assert/strict';
import {manualSubmissionFields,submissionCalendarDate,verifySubmission} from '../src/lib/supplement-submission.mjs';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';

const edition={id:'e',claimId:'c',jobId:'j',branchId:'b',supplementId:'s'},h='b'.repeat(64);
const fields={channel:'carrier_portal',submittedDate:'2026-11-18',timeZone:'America/Chicago',recipient:'  Carrier ',submissionReference:'ABC',sourceReference:'Receipt'};
test('calendar uses the reported local date after midnight UTC; typed observation requires all source fields',()=>{
  const date=submissionCalendarDate('2026-11-19T01:00:00Z','America/Chicago');
  assert.equal(date,'2026-11-18');assert.equal(manualSubmissionFields(fields,date,date).recipient,'Carrier');
  assert.throws(()=>manualSubmissionFields({...fields,sourceReference:'  '},date,date));
  assert.throws(()=>manualSubmissionFields({...fields,submittedDate:'2026-02-31'},'2026-01-01',date));
  assert.throws(()=>manualSubmissionFields({...fields,submittedDate:'2026-11-19'},date,date));
});
test('submission history preserves the original receipt and edition after supersession',async()=>{
  const event={...edition,...fields,id:'observation',revision:1,previousSha256:null,sourceSha256:h,editionRevision:1,
    reviewSha256:h,reviewId:'r',editionSha256:h,editionId:edition.id,actor:'recorder',createdAt:'2026-11-19T01:00:00Z'};
  const saved={...event,sha256:await handoffReportHash(event),superseded:true};
  assert.equal(await verifySubmission(saved,edition),saved);await assert.rejects(verifySubmission({...saved,submissionReference:'different'},edition));
});
