import assert from 'node:assert/strict';
import {runCase} from './operating-budgets-scenario.mjs';

export const checkShock=(harness,action,lines,before,after,summary)=>runCase(harness,action,({event,events,detail})=>{
  assert.deepEqual([...event.result.affectedLines].sort(),[...lines].sort());
  assert.equal(event.result.months.length,12);
  for(const row of event.result.months){
    assert.equal(row.baselineCents,before);
    assert.equal(row.scenarioCents,after);
    assert.equal(row.differenceCents,String(BigInt(after)-BigInt(before)));
  }
  assert.equal(event.result.change.scenario.sha256,events.P9BU.sha256);
  assert.equal(detail.workbook.state,'approved');
  assert.equal(events.P9BR.result.report.totals.netIncomeCents,'-8798399');
  return summary;
});
