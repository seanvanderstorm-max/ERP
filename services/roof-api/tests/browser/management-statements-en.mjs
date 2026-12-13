import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {exercise} from './management-statements-team.mjs';
import {checkUnit} from './management-statements-check-unit.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,async({event,result,detail,article,f})=>{
    assert.ok(Array.isArray(result.branches)&&result.branches.length>0);
    assert.ok(Array.isArray(result.departments)&&result.departments.length>0);
    await checkUnit(article,'Branch',f.admin.branchIds[0],'5000',['$600.00','$0.00','$600.00']);
    await checkUnit(article,'Department','INSTALL','5000',['$400.00','$25.00','$425.00']);
    const frames=detail.history.find(e=>e.sha256===event.data.centers.sha256);assert.equal(frames.action,'build_adjusted_centers');
    return 'rolled up the adjusted cost centers into distinct branch and department statements tied to the same center edition.';
  });
}
