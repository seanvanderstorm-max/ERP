import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,({event,result,detail})=>{
    const {prior,current}=result.statement;
    assert.equal(prior.netIncomeCents,'30000');assert.equal(current.netIncomeCents,'38000');
    assert.equal(current.revenueCents,'75000');assert.equal(current.grossProfitCents,'50000');
    assert.equal(BigInt(current.grossProfitCents)-BigInt(current.expenseCents),38000n);
    return 'compared $750 of February revenue and $500 gross profit with the source statements, tying net income to $380 after overhead.';
  });
}
