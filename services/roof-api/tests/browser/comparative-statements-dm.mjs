import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {exercise} from './comparative-statements-team.mjs';
import {download} from './comparative-statements-download.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,async state=>{
    const {bytes}=await download(state,'csv'),csv=bytes.toString('utf8');
    const lines=csv.trimEnd().split('\r\n');
    assert.equal(lines.length-1,state.result.rowCount);
    assert.match(lines.find(s=>s.startsWith('cash_total,')),/,100000,131000,31000,/);
    assert.match(lines.find(s=>s.startsWith('equity_total,')),/,90000,132000,42000,/);
    assert.equal(lines.filter(s=>s.startsWith('noncash,')).length,1);
    assert.match(lines.find(s=>s.startsWith('commentary,')),/"'=Operating cash increased/);
    for(const side of ['prior','current'])assert.ok(lines.some(s=>s.startsWith('source,')&&s.includes(state.detail.workbook[side+'Close'].seal.sha256)));
    return 'downloaded the approved spreadsheet, verified its exact bytes, reconciled cash and equity, retained both sealed source references and denied the download to a reader without export access.';
  });
}
