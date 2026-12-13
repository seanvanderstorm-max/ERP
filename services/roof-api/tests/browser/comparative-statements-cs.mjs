import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,({event,result,detail})=>{
    assert.equal(result.variance.code,event.data.code);
    const saved=detail.history.findLast(e=>e.action==='list_material_exceptions').result.register;
    assert.equal(result.registerSha256,saved.registerSha256);
    assert.deepEqual(result.variance,saved.rows.find(row=>row.code===event.data.code));
    assert.ok(event.data.explanation.length>8);
    return 'retained the preparer’s wording against the exact material account difference and the reviewed exception register.';
  });
}
