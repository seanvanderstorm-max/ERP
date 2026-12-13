import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';
import {post} from './comparative-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,async({event,result,session,action,data})=>{
    assert.equal(event.data.fromCode,'2400');assert.equal(event.data.toCode,'1500');assert.equal(event.data.amountCents,'5000');
    assert.equal(result.fundingRemainingCents,'0');assert.equal(result.receivingRemainingCents,'-8000');
    await post(session,action,data,event,409);
    return 'paired $50 of equipment financing with the asset acquisition, leaving $80 of cash equipment purchases and no unallocated debt increase.';
  });
}
