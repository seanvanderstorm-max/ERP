import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,({event,result,detail})=>{
    assert.equal(result.earningsCents,'38000');assert.equal(result.movementCents,'-3000');
    assert.equal(result.netFlowCents,'35000');
    assert.equal(result.rows.find(row=>row.code==='1110').cashEffectCents,'-6000');
    assert.equal(result.rows.find(row=>row.code==='2000').cashEffectCents,'3000');
    return 'reconciled $380 profit to $350 operating cash after a $60 rise in receivables and a $30 increase in payables.';
  });
}
