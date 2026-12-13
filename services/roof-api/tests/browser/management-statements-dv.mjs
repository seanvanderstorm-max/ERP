import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';
import {act,post} from './management-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,async({session,action,data,event,result})=>{
    assert.equal(result.positiveCents,'400');assert.equal(result.negativeCents,'-400');
    const grossRows=[{center:'SERVICE',amountCents:'600',reference:'Expedited labor charge'},
      {center:'SERVICE',amountCents:'-200',reference:'Crew return credit'},
      {center:'INSTALL',amountCents:'-400',reference:'Installation rebate'}];
    const wrong=grossRows.map((row,i)=>i===2?{...row,amountCents:'-399'}:row);
    await post(session,action,{...data,grossRows:wrong},event,409);
    const three=await act(session,action,{...data,grossRows});
    assert.equal(three.result.positiveCents,'600');assert.equal(three.result.negativeCents,'-600');
    assert.deepEqual(three.result.accountAllocation.slices,grossRows);
    const sameCenter=[{center:'SERVICE',amountCents:'800',reference:'Original service call supply charge'},
      {center:'SERVICE',amountCents:'-800',reference:'Refund slip for returned service call supplies'}];
    const refunded=await act(session,action,{...data,grossRows:sameCenter});
    assert.deepEqual(refunded.result.accountAllocation.slices,sameCenter);
    assert.deepEqual([refunded.result.positiveCents,refunded.result.negativeCents,refunded.result.accountAllocation.unassignedCents],['800','-800','0']);
    const duplicate=grossRows.map((r,i)=>i===1?{...r,reference:grossRows[0].reference}:r);
    await act(session,action,{...data,grossRows:duplicate},{clientError:'Use a distinct source for each entry in the same center.'});
    return 'reconciled signed costs across centers and a separate $8 charge and refund within one center, retained distinct evidence, and rejected a reused source and a one-cent mismatch.';
  });
}
