import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';
import {verifyJobCostEntry} from './verify-job-cost-entry.mjs';

export async function verify(harness){
  await verifyJobCostEntry(harness);
  return exercise(harness,seedComparison,({event,result,detail})=>{
    const source=result.set.priorClose;
    assert.equal(source.month,'2026-01');assert.equal(source.seal.sha256,event.data.seal.sha256);
    assert.equal(source.netIncomeCents,'30000');assert.equal(source.assetsCents,'160000');
    assert.equal(detail.workbook.currentClose,null);
    return 'attached the sealed January close, traced its fingerprint and verified $300 income and $1,600 assets while the current month remained open.';
  });
}
