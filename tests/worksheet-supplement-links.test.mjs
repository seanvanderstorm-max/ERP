import test from 'node:test';
import assert from 'node:assert/strict';
import {linkTotal,validWorksheetLinks,validWorksheetLinkEvent,validLinkReversal} from '../src/lib/worksheet-supplement-links.mjs';
const claim={id:'c',jobId:'j',branchId:'b'},sha256='c'.repeat(64),supplement={id:'s',revision:1,sha256,status:'draft',requestedCents:'10000'},
  worksheet={id:'w',revision:2,sha256,status:'approved',superseded:false};
const row=(code,differenceCents)=>({code,differenceCents,note:'Approved line',disposition:'pursue_supplement'});
const r={claimId:'c',revision:0,correctionRevision:0,supplement,worksheet,linkedCents:'0',remainingCents:'10000',eligibleLines:[row('RF','9999'),row('FL','1')]};
test('eligible worksheets respect exact remaining capacity, positive amounts and current approved status',()=>{
  assert.equal(linkTotal(r.eligibleLines),'10000');assert.equal(validWorksheetLinks(r,claim,supplement),true);
  assert.equal(validWorksheetLinks({...r,remainingCents:'9999'},claim,supplement),false);
  assert.equal(validWorksheetLinks({...r,eligibleLines:[row('FL','0')]},claim,supplement),false);
  assert.equal(validWorksheetLinks({...r,worksheet:{...worksheet,superseded:true}},claim,supplement),false);
  assert.equal(validWorksheetLinks({...r,linkedCents:'10001',remainingCents:'-1',eligibleLines:[]},claim,supplement),true);
});
test('a correction identifies and releases the exact original lines and amount',()=>{
  const e={id:'original',claimId:'c',jobId:'j',branchId:'b',supplement,worksheet,sha256,revision:1,previouslyLinkedCents:'0',coveredCents:'10000',lines:r.eligibleLines};
  const reversal={claimId:'c',jobId:'j',branchId:'b',supplement,sha256,linkId:'original',linkRevision:1,linkSha256:sha256,
    afterLinkRevision:1,correctionRevision:1,actor:'reviewer',createdAt:'2026-01-01',reason:'Wrong draft',coveredCents:'10000',lines:e.lines};
  assert.equal(validLinkReversal(reversal,e,claim,supplement),true);
  assert.equal(validLinkReversal({...reversal,linkId:'different'},e,claim,supplement),false);
  assert.equal(validLinkReversal({...reversal,coveredCents:'9999'},e,claim,supplement),false);
  assert.equal(validLinkReversal({...reversal,lines:[row('X','9999'),row('FL','1')]},e,claim,supplement),false);
});
test('recorded line coverage is independently totaled, unique and scoped to the supplement',()=>{
  const e={claimId:'c',jobId:'j',branchId:'b',supplement,worksheet,sha256,revision:1,previouslyLinkedCents:'0',coveredCents:'10000',lines:r.eligibleLines};
  assert.equal(validWorksheetLinkEvent(e,claim,supplement),true);
  assert.equal(validWorksheetLinkEvent({...e,coveredCents:'10001'},claim,supplement),false);
  assert.equal(validWorksheetLinkEvent({...e,lines:[row('A','5000'),row('A','5000')]},claim,supplement),false);
});
