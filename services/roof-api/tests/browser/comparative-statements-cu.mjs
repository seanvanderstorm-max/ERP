import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,({event,result,detail})=>{
    for(const side of ['prior','current']){
      const close=detail.workbook[side+'Close'],trace=result[side],row=close.rows.find(r=>r.code===trace.accountCode);
      assert.equal(trace.amountCents,row.amountCents);assert.equal(trace.traceSha256,row.traceSha256);
      assert.deepEqual(trace.seal,close.seal);
    }
    assert.notEqual(result.prior.traceSha256,result.current.traceSha256);
    return 'traced the same comparison row to two distinct source account fingerprints and verified both sealed monthly amounts.';
  });
}
