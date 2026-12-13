import test from 'node:test';
import assert from 'node:assert/strict';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';
import {verifySupplementPackage} from '../src/lib/supplement-package.mjs';

const hash='a'.repeat(64),claim={id:'c',jobId:'j',branchId:'b'},supplement={id:'s'},pin={revision:1,versionId:'v',sha256:hash};
const report={format:'roofus-supplement-package-v1',delivery:'not_sent',financialEffect:'none',
  claim:{...pin,id:'c'},job:{id:'j',branchId:'b',revision:1},supplement:{...pin,id:'s',claimRevision:1,claimVersionId:'cv',sourceStale:false,requestedCents:'310',responseCents:null},
  coverage:{status:'unlinked',linkCount:0,reversalCount:0,grossLinkedCents:null,reversedCents:null,activeLinkedCents:null,remainingRequestedCents:'310',activeLines:[],journalSha256:hash},
  evidence:{count:0,items:[],statusCounts:{needed:0,gathering:0,obtained:0,not_needed:0}}};
const preview=async report=>({capturedAt:'2026-10-10T12:00:00Z',sourceSha256:await handoffReportHash(report),report});
test('unlinked requests retain unknown coverage, and reversed requests retain recorded zero',async()=>{
  assert.equal(await verifySupplementPackage(await preview(report),claim,supplement),report);
  const corrected={...report,coverage:{...report.coverage,status:'all_reversed',linkCount:1,reversalCount:1,grossLinkedCents:'100',
    reversedCents:'100',activeLinkedCents:'0'}};
  assert.equal(await verifySupplementPackage(await preview(corrected),claim,supplement),corrected);
  await assert.rejects(verifySupplementPackage(await preview({...report,coverage:{...report.coverage,activeLinkedCents:'0'}}),claim,supplement));
});
test('amounts above the manual request remain a signed difference; bad pins and incorrect totals fail',async()=>{
  const line={code:'FL',amountCents:'500',linkId:'l',linkRevision:1,worksheetRevision:2,worksheetSha256:hash};
  const linked={...report,coverage:{...report.coverage,status:'linked',linkCount:1,grossLinkedCents:'500',reversedCents:'0',activeLinkedCents:'500',remainingRequestedCents:'-190',activeLines:[line]}};
  assert.equal(await verifySupplementPackage(await preview(linked),claim,supplement),linked);
  await assert.rejects(verifySupplementPackage(await preview({...linked,coverage:{...linked.coverage,remainingRequestedCents:'190'}}),claim,supplement));
  await assert.rejects(verifySupplementPackage({...await preview(linked),sourceSha256:hash},claim,supplement));
});
