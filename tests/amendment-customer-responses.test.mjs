import test from 'node:test';
import assert from 'node:assert/strict';
import {customerResponseCommand,validCustomerDecision} from '../src/lib/amendment-decisions.mjs';
import {pricingLockMessage} from '../src/lib/amendment-pricing.mjs';
const sha='a'.repeat(64),customerId='customer',amendment={amendmentId:'am',base:{customerId}};
const receipt={id:'delivery',revision:1,sha256:sha,editionSha256:sha,contentSha256:sha,intendedSigner:'Ana Owner',presentedDate:'2026-11-19',timeZone:'America/Chicago'};
const report={revision:0,sha256:null,decisionStatus:'pending',currentPresentation:receipt};
const draft={basis:null,respondentName:' Ana Owner ',responseDate:'2026-11-20',sourceReference:' Letter 4 ',counterTerms:'Remove unused decking.',proposedNet:'-12.68'};
const now=Date.parse('2026-11-21T17:00:00Z');
test('records a sourced counter or decline on an exact presentation, preserving terms-only vs zero-dollar offers',()=>{
  assert.equal(customerResponseCommand(report,receipt,draft,'counteroffer',now).proposedNetCents,'-1268');
  assert.equal(customerResponseCommand(report,receipt,{...draft,proposedNet:''},'counteroffer',now).proposedNetCents,null);
  assert.equal(customerResponseCommand(report,receipt,{...draft,proposedNet:'0.00'},'counteroffer',now).proposedNetCents,'0');
  assert.equal(Object.hasOwn(customerResponseCommand(report,receipt,draft,'decline',now),'counterTerms'),false);
  for(const bad of [{responseDate:'2026-11-18'},{respondentName:'Other person'},{proposedNet:'-.5001'}])
    assert.throws(()=>customerResponseCommand(report,receipt,{...draft,...bad},'counteroffer',now));
  assert.match(pricingLockMessage({decisionStatus:'declined'}),/declined/);
});
test('accepting counter terms retains their original revision, carries no signature and has no financial effect',()=>{
  const e={id:'d',revision:2,sha256:sha,amendmentId:'am',customerId,action:'accept_counter_terms',decisionStatus:'counter_accepted_awaiting_edition',
    actor:'controller',createdAt:'2026-11-21T10:00:00Z',financialEffect:'none',edition:{id:'ed',revision:1,sha256:sha,contentSha256:sha},
    presentation:{id:'delivery',revision:1,sha256:sha},respondentName:'Ana Owner',responseDate:'2026-11-20',
    sourceReference:'Letter 4',counterTerms:'Remove unused decking.',proposedNetCents:'-1268',counteroffer:{id:'offer',revision:1,sha256:sha},acceptanceNote:'Prepare a revised offer.'};
  assert.ok(validCustomerDecision(e,amendment));
  for(const patch of [{decisionStatus:'signed'},{financialEffect:'posted'},{counteroffer:null},{proposedNetCents:'12.50'}])
    assert.equal(validCustomerDecision({...e,...patch},amendment),false);
});
