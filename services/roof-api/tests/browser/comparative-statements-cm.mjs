import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,({event,result,detail})=>{
    const rows=result.set.accounts, ar=rows.find(r=>r.code==='1110');
    assert.equal(ar.status,'renamed');assert.equal(ar.changeCents,'6000');
    assert.equal(rows.filter(r=>r.priorCode==='1100'||r.currentCode==='1110').length,1);
    assert.equal(rows.some(r=>r.classificationConflict),false);
    return 'validated the chart with one comparable receivables row and the $60 increase preserved across its rename.';
  });
}
