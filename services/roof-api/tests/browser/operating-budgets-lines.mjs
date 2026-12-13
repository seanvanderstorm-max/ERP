import assert from 'node:assert/strict';
import {runCase} from './operating-budgets-scenario.mjs';

export function verifyLine(harness,action,expectations,summary){
  return runCase(harness,action,({event,sample,detail})=>{
    const {line}=event.result,expected=expectations.map(String);
    assert.equal(expected.length,12);
    assert.equal(line.code,sample.line);
    assert.equal(line.account,sample.account);
    assert.deepEqual(line.monthlyCents,expected);
    assert.equal(line.annualCents,String(expected.reduce((total,n)=>total+BigInt(n),0n)));
    assert.deepEqual(detail.workbook.lines.find(row=>row.code===line.code).monthlyCents,expected);
    return summary;
  });
}
