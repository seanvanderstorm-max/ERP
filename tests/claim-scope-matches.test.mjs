import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validMatchHistory,validScopeMatch,validScopeMatchReport} from '../src/lib/claim-scope-matches.mjs';

test('a reviewed code match verifies both original amounts and reserves each unmatched source once',()=>{
  const hash='a'.repeat(64),source={revision:1,sha256:hash,sourceReference:'Estimate one'};
  const carrier={key:'RIDGE',line:{code:'RIDGE',description:'Cap',amountCents:'15000'}};
  const contractor={key:'CAP',line:{code:'CAP',description:'Ridge cap',amountCents:'20000'}};
  const match={id:'one',revision:1,sha256:hash,carrierSource:source,contractorSource:source,carrier,contractor,
    basis:'Same continuous ridge',reviewedBy:'reviewer',reviewedAt:'2026-07-17T12:00:00Z',differenceCents:'5000',status:'active',withdrawal:null};
  const report={revision:1,sha256:hash,carrier:source,contractor:source,carrierCandidates:[],contractorCandidates:[],matches:[match]};
  assert.ok(validScopeMatchReport(report));
  assert.equal(validScopeMatchReport({...report,carrierCandidates:[carrier]}),false);
  assert.equal(validScopeMatch({...match,differenceCents:'4999'}),false);
  assert.equal(validScopeMatch({...match,carrier:{...carrier,key:'WRONG'}}),false);
  const withdrawal={id:'two',revision:2,sha256:hash,basis:'Wrong elevation',actor:'reviewer',createdAt:'2026-07-18T12:00:00Z'};
  assert.ok(validMatchHistory({items:[{...match,status:'withdrawn',withdrawal}],nextBeforeRevision:1},3));
  assert.equal(validMatchHistory({items:[match,match],nextBeforeRevision:null}),false);
});
