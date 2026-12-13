import assert from 'node:assert/strict';
import {runCase} from './operating-budgets-scenario.mjs';

export const verify=harness=>runCase(harness,'submit_budget',({event,events,detail})=>{
  assert.equal(detail.workbook.state,'submitted');
  assert.equal(event.data.report.sha256,events.P9BR.sha256);
  assert.deepEqual(event.result.totals,events.P9BR.result.report.totals);
  return 'submitted the controller’s calculated budget, checked the exact report edition and confirmed that submitted totals still tied to the reviewed annual plan.';
});
