import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';
import {act,post} from './management-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,async({session,action,event,data,result})=>{
    assert.equal(result.distributedCents,'60000');assert.equal(result.accountAllocation.unassignedCents,'0');
    assert.deepEqual(result.spread,[{center:'INSTALL',amountCents:'40000'},{center:'SERVICE',amountCents:'20000'}]);
    await post(session,action,data,event,409);
    const remainder=await act(session,action,{...data,account:'6000',reference:'Allocate the remaining shared office overhead.'});
    const alloc=remainder.result.accountAllocation;
    assert.deepEqual(remainder.result.spread,[{center:'INSTALL',amountCents:'6667'},{center:'SERVICE',amountCents:'3333'}]);
    assert.equal(alloc.allocatedCents,'24000');assert.equal(alloc.slices.length,4);
    return 'split $600 of direct costs into $400 and $200, then apportioned the remaining $100 overhead as $66.67 and $33.33 while preserving earlier direct allocations.';
  });
}
