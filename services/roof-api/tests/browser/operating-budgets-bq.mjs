import assert from 'node:assert/strict';
import {runCase} from './operating-budgets-scenario.mjs';

export const verify=harness=>runCase(harness,'allocate_overhead',({event,detail})=>{
  const split=event.result.pool.allocations;
  assert.deepEqual(split.find(r=>r.department==='SERVICE').monthlyCents,Array(12).fill('15000'));
  assert.deepEqual(split.find(r=>r.department==='INSTALL').monthlyCents,Array(12).fill('10000'));
  const source=detail.workbook.lines.find(r=>r.code==='SHOP');
  assert.equal(source.annualCents,'300000');
  assert.equal(detail.workbook.lines.filter(r=>r.code==='SHOP').length,1);
  return 'split $250 monthly shop rent between service ($150) and installation ($100), while keeping a single $3,000 annual company expense.';
});
