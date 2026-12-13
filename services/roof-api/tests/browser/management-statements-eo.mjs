import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {exercise} from './management-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,({event,result,detail})=>{
    assert.equal(result.differenceCents,'0');assert.equal(result.company.netIncomeCents,'16000');
    const retained=detail.workbook.close;assert.equal(retained.netIncomeCents,'16000');
    assert.equal(retained.incomeCents,'100000');assert.equal(retained.costOfSalesCents,'60000');
    return 'reconciled the adjustment views to $160 company earnings while the sealed $1,000 revenue and $600 direct costs remained traceable.';
  });
}
