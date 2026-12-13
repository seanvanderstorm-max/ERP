import assert from 'node:assert/strict';
import {act} from './operating-budgets-driver.mjs';
import {runCase} from './operating-budgets-scenario.mjs';

export const verify=harness=>runCase(harness,'define_overhead_pool',async({event,session,detail})=>{
  assert.equal(event.result.pool.line,'SHOP');
  assert.equal(detail.workbook.lines.filter(l=>l.code==='SHOP').length,1);
  await act(session,'define_overhead_pool',{lineRef:'SHOP',reason:'Check duplicate designation of shop overhead.'},{status:409});
  return 'designated company-wide shop rent as a shared overhead pool, rejected designating it a second time, and confirmed the underlying expense line stayed singular.';
});
