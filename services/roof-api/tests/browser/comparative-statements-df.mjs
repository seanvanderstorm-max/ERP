import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,({event,result,detail})=>{
    assert.equal(result.netChangeCents,'31000');assert.equal(result.calculatedClosingCents,'131000');
    assert.equal(result.differenceCents,'0');assert.equal(result.reportedClosingCents,result.calculatedClosingCents);
    const flows=['operating','investing','financing'].map(name=>detail.history.find(e=>e.sha256===result[name].sha256).result.netFlowCents);
    assert.deepEqual(flows,['35000','-8000','4000']);
    return 'tied $1,000 opening cash plus $350 operating, minus $80 investing and plus $40 financing to the reported $1,310 close.';
  });
}
