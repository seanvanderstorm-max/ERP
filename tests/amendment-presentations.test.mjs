import test from 'node:test';
import assert from 'node:assert/strict';
import {presentationCommand,validPresentationPage} from '../src/lib/amendment-presentations.mjs';
const sha='a'.repeat(64),digest='b'.repeat(64),edition={id:'ed',revision:1,sha256:sha,contentSha256:digest};
const empty={revision:0,sha256:null,eligibleEdition:edition,latest:null,items:[],nextBeforeRevision:null};
const draft={basis:null,editionSha256:sha,recipientName:'  Office manager ',intendedSigner:'C. Owner',channel:'customer_portal',
  presentedDate:'2026-11-20',sourceReference:'Presentation log 39',timeZone:'America/Chicago'};
test('the receipt command pins the actual edition, recipient, signer and local observation date',()=>{
  const now=Date.parse('2026-11-21T01:00:00Z'),cmd=presentationCommand(empty,draft,now);
  assert.equal(cmd.contentSha256,digest);assert.equal(cmd.recipientName,'Office manager');assert.equal(cmd.intendedSigner,draft.intendedSigner);
  assert.equal(cmd.expectedRevision,0);
  for(const patch of [{presentedDate:'2026-11-21'},{presentedDate:'2026-02-30'},{editionSha256:digest},
    {timeZone:'Bad/Place'},{sourceReference:' '},{channel:'other_channel'}])assert.throws(()=>presentationCommand(empty,{...draft,...patch},now));
});
test('prior observed presentations remain individually identifiable after eligibility changes',()=>{
  const common={...draft,id:'first',amendmentId:'am',editionId:'ed',editionRevision:1,revision:1,sha256:sha,contentSha256:digest,
    actor:'office',createdAt:'2026-11-21T11:00:00Z',decisionStatus:'pending',financialEffect:'none'};
  const second={...common,id:'second',revision:2,sha256:digest,recipientName:'Project office'};
  const report={revision:2,sha256:digest,eligibleEdition:null,latest:second,items:[second,common],nextBeforeRevision:null};
  assert.equal(validPresentationPage(report,'am'),true);
  assert.equal(validPresentationPage({...report,items:[common,second]},'am'),false);
  assert.equal(validPresentationPage({...report,latest:{...second,decisionStatus:'accepted'}},'am'),false);
  assert.equal(validPresentationPage({...report,items:[common]},'am',2),true);
});
