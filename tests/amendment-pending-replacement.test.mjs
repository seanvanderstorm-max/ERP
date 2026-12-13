import test from 'node:test';
import assert from 'node:assert/strict';
import {presentationCommand} from '../src/lib/amendment-presentations.mjs';
import {samePresentedOffer} from '../src/lib/amendment-decisions.mjs';
import {blankPriceLine,priceRequest} from '../src/lib/amendment-pricing.mjs';
const h='a'.repeat(64),b='b'.repeat(64),edition={id:'ed',revision:1,sha256:h,contentSha256:b};
const latest={revision:1,sha256:h,intendedSigner:'First Owner',editionSha256:h,contentSha256:b};
const report={revision:1,sha256:h,decisionRevision:0,decisionSha256:null,latest,replacementEdition:edition};
const draft={action:'replace',basis:h,editionSha256:h,decisionRevision:0,decisionSha256:null,replacementReason:'Owner changed authorized signer',
  intendedSigner:'Second Owner',recipientName:'Project office',timeZone:'America/Chicago',presentedDate:'2026-11-20',channel:'mail',sourceReference:'Receipt 4'};
test('an actual changed signer or edition carries the reason and exact historical decision basis',()=>{
  const now=Date.parse('2026-11-21T17:00:00Z'),cmd=presentationCommand(report,draft,now);
  assert.equal(cmd.action,'replace');assert.equal(cmd.expectedDecisionRevision,0);assert.equal(cmd.replacementReason,draft.replacementReason);
  for(const change of [{intendedSigner:' FIRST  OWNER '},{replacementReason:''},{decisionRevision:1}])
    assert.throws(()=>presentationCommand(report,{...draft,...change},now));
  assert.equal(samePresentedOffer(latest,{...latest,revision:5},4),false);
  assert.equal(samePresentedOffer({...latest,revision:4},{...latest,revision:5},4),true);
});
test('new pricing must equal an accepted counter amount and identify its original decision',()=>{
  const counter={decisionRevision:3,decisionSha256:h,counteroffer:{id:'o',revision:2,sha256:b},counterTerms:'Remove unused decking.',proposedNetCents:'-1200'};
  const r={revision:4,sha256:b,candidates:[],acceptedCounter:counter};
  const d={useCounter:true,counterSha256:h,note:'Adopt the accepted change',items:[{...blankPriceLine('deduction'),code:'DECK',label:'Unused deck',amount:'12'}]};
  assert.deepEqual(priceRequest(r,d).acceptedCounter,{decisionRevision:3,decisionSha256:h});
  assert.throws(()=>priceRequest({...r,acceptedCounter:{...counter,proposedNetCents:'-1199'}},d),/must equal/);
  assert.throws(()=>priceRequest(r,{...d,counterSha256:b}),/current accepted/);
  assert.ok(priceRequest({...r,acceptedCounter:{...counter,proposedNetCents:null}},d));
});
