import assert from 'node:assert/strict';
import {test} from 'node:test';
import {scopeReviewReasons,validReviewReasons} from '../src/lib/claim-scope-discrepancies.mjs';
import {worksheetDraft} from '../src/lib/variance-worksheet.mjs';

test('an equal-dollar worksheet records material source differences and distinguishes missing figures from zero',()=>{
  const line={code:'RF',description:'Roof',amountCents:'0',quantity:'5',unit:'SQ',scopeStatus:'included',scopeReason:' Owner work '};
  const row={code:'RF',carrier:line,contractor:{...line,unit:'SF',scopeReason:'OWNER   WORK',taxCents:'0',statedAcvCents:'0'},status:'matched',differenceCents:'0'};
  const reasons=['quantity','tax','cash_value'];
  assert.deepEqual(scopeReviewReasons(row),reasons);
  assert.ok(validReviewReasons({...row,reviewReasons:reasons},true));
  assert.equal(validReviewReasons({...row,reviewReasons:['tax','quantity','cash_value']},true),false);
  const report={carrier:{},contractor:{},lines:[row]},worksheet={revision:0,latest:null};
  const active=worksheetDraft(report,worksheet,undefined,true);assert.equal(active.reviewScope,'source_facts');assert.equal(active.lines.length,1);
  assert.equal(worksheetDraft(report,worksheet,undefined,false).lines.length,0);
  active.lines[0].note='Five squares on the estimator sheet';active.lines[0].disposition='needs_clarification';
  assert.equal(worksheetDraft(report,worksheet,active).lines[0].note,active.lines[0].note);
  const revised={...row,carrier:{...line,quantity:'4.5'}};
  assert.equal(worksheetDraft({...report,lines:[revised]},worksheet,active).lines[0].note,'');
  assert.deepEqual(scopeReviewReasons({...row,carrier:null,differenceCents:'0'}),['source_only']);
});
