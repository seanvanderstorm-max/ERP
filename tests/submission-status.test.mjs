import test from 'node:test';
import assert from 'node:assert/strict';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';
import {validStatusFields,verifyStatusSummary} from '../src/lib/submission-status.mjs';

const submission={id:'submission',supplementId:'s',jobId:'j',claimId:'c',branchId:'b',sha256:'c'.repeat(64),submittedDate:'2026-11-15',timeZone:'America/Chicago'};
const report={supplementId:'s',submissionId:submission.id,submissionSha256:submission.sha256,submittedDate:submission.submittedDate,timeZone:submission.timeZone,
  status:'active',revision:0,latest:null};
test('existing submissions start active, a signed withdrawal binds to one submission and resulting status',async()=>{
  assert.equal(await verifyStatusSummary(report,submission),report);
  await assert.rejects(verifyStatusSummary({...report,status:'withdrawn'},submission));
  const event={id:'e',supplementId:'s',submissionId:'submission',submissionSha256:submission.sha256,jobId:'j',claimId:'c',branchId:'b',revision:1,
    previousSha256:null,previousStatus:'active',status:'withdrawn',action:'withdraw',observedDate:'2026-11-17',timeZone:submission.timeZone,
    sourceReference:'portal 23',reason:'Withdrawal confirmed',actor:'operator',createdAt:'2026-11-18T00:00:00Z'};
  const current={...report,status:'withdrawn',revision:1,latest:{...event,sha256:await handoffReportHash(event)}};
  assert.equal(await verifyStatusSummary(current,submission),current);
  await assert.rejects(verifyStatusSummary({...current,status:'active'},submission));
  await assert.rejects(verifyStatusSummary({...current,latest:{...current.latest,sourceReference:'other'}},submission));
  await assert.rejects(verifyStatusSummary(current,{...submission,id:'unrelated'}));
});
test('status evidence and observed date are verified against the applicable transition dates',()=>{
  const fields={observedDate:'2026-11-16',sourceReference:'  call ref  ',reason:' corrected '};
  assert.deepEqual(validStatusFields(fields,submission.submittedDate,'2026-11-19'),{...fields,sourceReference:'call ref',reason:'corrected'});
  assert.throws(()=>validStatusFields(fields,'2026-11-17','2026-11-19'));assert.throws(()=>validStatusFields({...fields,reason:'  '},submission.submittedDate,'2026-11-19'));
  assert.throws(()=>validStatusFields({...fields,observedDate:'2026-02-31'},'2026-01-01','2026-11-19'));
});
