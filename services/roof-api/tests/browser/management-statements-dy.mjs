import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';
import {post} from './management-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,async({session,action,event,data,result})=>{
    assert.equal(result.totalWeight,'3');
    assert.deepEqual(result.driver.weights,[{center:'INSTALL',weight:'2'},{center:'SERVICE',weight:'1'}]);
    assert.equal(result.driver.reference,data.reference);
    await post(session,action,{...data,weights:[{center:'INSTALL',weight:1},{center:'INSTALL',weight:2}]},event,400);
    return 'recorded the supported one-to-two roof-square driver, tied it to the two cost centers and rejected weighting one center twice.';
  });
}
