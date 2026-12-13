import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,({event,result,detail})=>{
    const rows=result.chart.rows;
    assert.equal(rows.find(row=>row.code==='1100').status,'discontinued');
    assert.equal(rows.find(row=>row.code==='1110').status,'new');
    assert.equal(rows.find(row=>row.code==='1000').status,'continuing');
    return 'distinguished the discontinued January receivables code from the newly introduced February code while preserving the continuing cash account.';
  });
}
