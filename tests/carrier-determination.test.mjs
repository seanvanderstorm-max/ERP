import test from 'node:test';
import assert from 'node:assert/strict';
import {determinationAmount,verifyDeterminationReport} from '../src/lib/carrier-determination.mjs';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';
const h='c'.repeat(64),s={id:'submission',supplementId:'s',claimId:'c',jobId:'j',branchId:'b',editionId:'e',editionRevision:1,editionSha256:h,
  sha256:h,submittedDate:'2026-11-18',timeZone:'America/Chicago'};
test('full and denial preserve explicit zero amounts and partial approvals must be strictly between zero and the frozen total',()=>{
  assert.equal(determinationAmount('partial_approval','4567','20.01'),'2001');assert.equal(determinationAmount('full_approval','0','0.00'),'0');
  assert.equal(determinationAmount('denial','0','0.00'),'0');assert.throws(()=>determinationAmount('partial_approval','4567','45.67'));
  assert.throws(()=>determinationAmount('partial_approval','4567','0'));assert.throws(()=>determinationAmount('denial','4567','0.01'));
});
test('latest amount reconciles to the replacement record and a missing decision remains unknown',async()=>{
  const r={submissionId:s.id,supplementId:'s',submissionSha256:h,submittedDate:s.submittedDate,timeZone:s.timeZone,requestedCents:'4567',
    revision:0,latest:null,approvedCents:null};assert.equal(await verifyDeterminationReport(r,s),r);
  await assert.rejects(verifyDeterminationReport({...r,approvedCents:'0'},s));
  const e={id:'event',claimId:'c',jobId:'j',branchId:'b',supplementId:'s',submissionId:s.id,submissionSha256:h,editionId:'e',
    editionRevision:1,editionSha256:h,requestedCents:'4567',decision:'full_approval',approvedCents:'4567',determinationDate:'2026-11-18',
    timeZone:s.timeZone,sourceReference:'letter 2',reason:'Approved',replacementReason:'Corrected letter',revision:2,previousSha256:h,
    actor:'staff',createdAt:'2026-11-19T02:00:00Z'};
  const latest={...e,sha256:await handoffReportHash(e)},report={...r,revision:2,latest,approvedCents:'4567'};
  assert.equal(await verifyDeterminationReport(report,s),report);
  await assert.rejects(verifyDeterminationReport({...report,approvedCents:'6568'},s));
});
