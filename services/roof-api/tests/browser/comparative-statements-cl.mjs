import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,({event,result,detail})=>{
    assert.equal(result.priorCode,'1100');assert.equal(result.currentCode,'1110');
    assert.equal(result.classification,'asset');
    assert.equal(detail.workbook.priorClose.rows.find(r=>r.code==='1100').amountCents,'20000');
    assert.equal(detail.workbook.currentClose.rows.find(r=>r.code==='1110').amountCents,'26000');
    return 'mapped the renamed receivables account and retained the independent $200 and $260 balances on the two original account codes.';
  });
}
