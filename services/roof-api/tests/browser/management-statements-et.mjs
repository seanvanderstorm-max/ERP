import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {exercise} from './management-statements-team.mjs';
import {download} from './management-statements-download.mjs';
import {checkComparativeDownload} from './management-statements-compare-export.mjs';
import {verify as verifyComparativeCSV} from './comparative-statements-dm.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,async state=>{
    const {bytes}=await download(state,'csv');
    const rows=bytes.toString('utf8').trimEnd().split('\r\n');assert.equal(rows.length-1,state.result.rowCount);
    const directCost=rows.find(row=>row.includes('cost_center,"SERVICE","5000"'));
    assert.match(directCost,/,20000,-2500,17500,/);
    const installed=rows.find(row=>row.includes('cost_center,"INSTALL","5000"'));
    assert.match(installed,/,40000,2500,42500,/);
    assert.ok(rows.some(row=>row.includes('company_account')&&row.includes(',"4000",')&&/,100000,0,100000,/.test(row)));
    assert.ok(rows.some(row=>row.includes('adjustment_register')&&row.includes('reversal')));
    const source=state.detail.workbook.close;
    assert.ok(rows.some(row=>row.includes('report_context,')&&row.includes('"Frozen source close"')&&row.includes(source.seal.sha256)));
    assert.ok(rows.some(row=>row.includes('report_context,')&&row.includes('"sourceBookId"')&&row.includes(source.seal.id)));
    assert.ok(rows.some(row=>row.includes('policy,')&&row.includes('"approval"')&&row.includes(state.events.P9EC.sha256)));
    assert.ok(rows.some(row=>row.includes('commentary,')&&row.includes("\"'=February labor")));
    await checkComparativeDownload(harness,'P9DM',verifyComparativeCSV);
    return 'downloaded the approved management spreadsheet, checked its accounting source, policy, formula-safe commentary, and $25 transfer, then verified the existing comparative spreadsheet and its export permission.';
  });
}
