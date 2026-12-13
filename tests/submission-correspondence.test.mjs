import test from 'node:test';
import assert from 'node:assert/strict';
import {correspondenceFields,verifyCorrespondence} from '../src/lib/submission-correspondence.mjs';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';
const h='c'.repeat(64),submission={id:'s1',supplementId:'s',claimId:'c',jobId:'j',branchId:'b',sha256:h,submittedDate:'2026-11-18',timeZone:'America/Chicago'};
const form={kind:'information_request',observedDate:'2026-11-18',sourceReference:' Receipt ',note:' Need details ',dueDate:''};
test('facts require dated evidence and notes; a due date is optional but cannot precede the request',()=>{
  const fields=correspondenceFields(form,submission,null,'2026-11-19');assert.equal(fields.dueDate,null);assert.equal(fields.sourceReference,'Receipt');
  assert.throws(()=>correspondenceFields({...form,sourceReference:' '},submission,null,'2026-11-19'));
  assert.throws(()=>correspondenceFields({...form,dueDate:'2026-11-17'},submission,null,'2026-11-19'));
  assert.throws(()=>correspondenceFields({...form,kind:'reply'},submission,{id:'r',observedDate:'2026-11-19'},'2026-11-19'));
});
test('reply retains the exact request digest, revision and reference',async()=>{
  const e={...correspondenceFields({...form,kind:'reply'},submission,{id:'original',observedDate:'2026-11-18'},'2026-11-19'),
    id:'event',revision:2,previousSha256:h,supplementId:'s',claimId:'c',jobId:'j',branchId:'b',submissionId:'s1',
    submissionSha256:h,timeZone:'America/Chicago',requestRevision:1,requestReference:'REQ-1',requestSha256:h,actor:'staff',createdAt:'2026-11-19T01:00:00Z'};
  const saved={...e,sha256:await handoffReportHash(e)};
  assert.equal(await verifyCorrespondence(saved,submission),saved);
  await assert.rejects(verifyCorrespondence({...saved,requestReference:'REQ-2'},submission));
});
