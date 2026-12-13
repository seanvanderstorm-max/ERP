import test from 'node:test';
import assert from 'node:assert/strict';
import {validEditionPage,verifyEdition} from '../src/lib/supplement-package-editions.mjs';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';

const h='a'.repeat(64),ctx={id:'c',jobId:'j',branchId:'b'},s={id:'s'},pin={revision:1,versionId:'v',sha256:h};
const report={format:'roofus-supplement-package-v1',financialEffect:'none',delivery:'not_sent',claim:{...pin,id:'c'},job:{id:'j',revision:1,branchId:'b'},
  supplement:{...pin,id:'s',sourceStale:false,claimRevision:1,claimVersionId:'vc',requestedCents:'650',responseCents:null},
  coverage:{journalSha256:h,linkCount:0,reversalCount:0,grossLinkedCents:null,reversedCents:null,activeLinkedCents:null,
    activeLines:[],remainingRequestedCents:'650',status:'unlinked'},evidence:{count:0,items:[],statusCounts:{needed:0,gathering:0,obtained:0,not_needed:0}}};
const event={id:'e',claimId:'c',jobId:'j',branchId:'b',supplementId:'s',supplementVersionId:'v',revision:1,previousSha256:null,
  createdAt:'2026-10-10T12:00:00Z',actor:'preparer',note:'Ready for review',sourceSha256:await handoffReportHash(report),report};
const stored={...event,sha256:await handoffReportHash(event)};
test('saved edition excludes only server-derived change status from the original evidence digest',async()=>{
  const changed={...stored,sourceChanged:true};assert.equal(await verifyEdition(changed,ctx,s),changed);
  await assert.rejects(verifyEdition({...stored,note:'Different note'},ctx,s));
  await assert.rejects(verifyEdition({...stored,supplementVersionId:'different'},ctx,s));
});
test('edition list checks source change indications and monotonic revisions',()=>{
  const page={supplementId:'s',revision:1,currentSourceSha256:h,items:[{...stored,sourceChanged:true}],nextBeforeRevision:null};
  assert.equal(validEditionPage(page,s),true);assert.equal(validEditionPage({...page,revision:2},s),false);
  assert.equal(validEditionPage({...page,currentSourceSha256:event.sourceSha256},s),false);
});
