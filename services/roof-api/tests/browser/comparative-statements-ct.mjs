import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';
import {post} from './comparative-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,({event,result,detail})=>{
    const source=detail.history.find(e=>e.sha256===event.data.explanation.sha256);
    assert.notEqual(source.actor,event.actor);assert.equal(result.code,source.data.code);
    assert.equal(result.changeCents,source.result.variance.changeCents);
    assert.equal(result.decision,'approve');
    return 'recorded an independent variance decision and tied the approval to the account and exact dollar change explained by the preparer.';
  },({admin,action,data,head})=>post(admin,action,data,head,409));
}
