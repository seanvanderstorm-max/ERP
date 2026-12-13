import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {exercise} from './comparative-statements-team.mjs';
import {post} from './comparative-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,({event,result,detail})=>{
    assert.match(result.packetSha256,/^[a-f0-9]{64}$/);
    const source=detail.history.find(e=>e.sha256===event.data.checks.sha256);assert.ok(source);
    assert.notEqual(event.actor,source.actor);
    return 'independently approved the completed statement packet and reopened the fingerprint of the exact approved figures.';
  },({admin,action,data,head})=>post(admin,action,data,head,409));
}
