import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {exercise} from './management-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,({result,detail})=>{
    const {trace}=result;
    assert.equal(trace.transfer.transferCents,'1000');assert.equal(trace.decisions.length,2);
    assert.deepEqual(trace.decisions.map(d=>d.transfer.kind),['reclassification','reversal']);
    assert.ok(trace.decisions.every(d=>d.status==='approved'&&d.requestedBy!==d.decidedBy));
    const original=detail.history.find(e=>e.sha256===trace.original.sha256);
    assert.equal(original.result.transfer.transferCents,'1000');
    assert.equal(result.seal.sha256,detail.workbook.close.seal.sha256);
    return 'traced the original $10 transfer and its approved reversal through both sets of preparer and reviewer evidence to the exact company close.';
  });
}
