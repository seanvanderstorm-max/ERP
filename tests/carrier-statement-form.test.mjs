import test from 'node:test';
import assert from 'node:assert/strict';
import {statementForm,statementAmounts,statementArithmetic,validStatement} from '../src/lib/carrier-statement-form.mjs';

test('an explicit zero is a recorded amount and missing values round-trip as unknown',()=>{
  const draft=statementForm(null);
  assert.throws(()=>statementAmounts(draft),/at least one/);
  const amounts=statementAmounts({...draft,statedPriorPaymentsCents:'0'});
  assert.equal(amounts.statedPriorPaymentsCents,'0');assert.equal(amounts.rcvCents,null);
  assert.deepEqual(statementArithmetic(amounts),{status:'unknown',differenceCents:null});
  const form=statementForm({...amounts,sourceReference:'S-1',statementDate:'2026-01-01'});
  assert.equal(form.rcvCents,'');assert.equal(form.statedPriorPaymentsCents,'0.00');
});
test('RCV and both depreciation figures tie only to stated ACV with exact signed cents',()=>{
  const a={...statementAmounts(statementForm({rcvCents:'10010',statedAcvCents:'8100',recoverableDepreciationCents:'2000',
    nonrecoverableDepreciationCents:'10',deductibleCents:'500',statedPriorPaymentsCents:'3200'})),statementDate:'2026-01-01'};
  assert.deepEqual(statementArithmetic(a),{status:'difference',differenceCents:'-100'});
  assert.equal(validStatement({...a,arithmeticCheck:statementArithmetic(a)}),true);
  assert.equal(validStatement({...a,arithmeticCheck:{status:'matches',differenceCents:'0'}}),false);
  assert.deepEqual(statementArithmetic({...a,statedAcvCents:'8000'}),{status:'matches',differenceCents:'0'});
  assert.deepEqual(statementArithmetic({...a,nonrecoverableDepreciationCents:null}),{status:'unknown',differenceCents:null});
});
