import assert from 'node:assert/strict';
import {act} from './operating-budgets-driver.mjs';
import {runCase} from './operating-budgets-scenario.mjs';

export const verify=harness=>runCase(harness,'create_scenario',async({event,events,session,sample,detail})=>{
  assert.equal(event.result.scenario.baseline.sha256,events.P9BT.sha256);
  await act(session,'create_scenario',{...sample,label:sample.label.toUpperCase()},{status:409});
  assert.equal(detail.workbook.state,'approved');
  return 'opened a named pricing and staffing scenario against the approved fiscal plan, rejected a duplicate name, and kept the source approval and budget totals intact.';
});
