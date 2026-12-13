import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dispatchMetrics,isDispatchDrilldown,metricQuery,metricShare,verifyDispatchMetrics} from '../src/lib/service-dispatch-metrics.mjs';
const asOf='2026-11-20',all={asOf,status:'all',priority:'all',hold:'all',due:'all'},open={...all,status:'open'};
const drilldowns={total:all,open,closed:{...all,status:'closed'},urgent:{...open,priority:'urgent'},overdue:{...open,due:'overdue'},
  dueToday:{...open,due:'today'},onHold:{...open,hold:'held'},undated:{...open,due:'undated'}};
const counts={total:12,open:9,closed:3,urgent:7,overdue:3,dueToday:4,onHold:5,undated:2};
test('KPI counts span all pages and each drilldown replaces every prior filter under its comparison date',()=>{
  const result={asOf,counts,drilldowns};
  assert.equal(verifyDispatchMetrics(result,asOf),result);
  assert.equal(metricQuery(asOf),'/v1/service-dispatch/metrics?asOf='+asOf);
  assert.ok(isDispatchDrilldown(drilldowns.overdue,{...open,due:'overdue'}));
  assert.equal(isDispatchDrilldown(drilldowns.overdue,{...open,due:'overdue',priority:'urgent'}),false);
  for(const change of [{asOf:'2026-11-21'},{counts:{...counts,total:11}},{counts:{...counts,onHold:10}},{counts:{...counts,undated:3}},
    {drilldowns:{...drilldowns,onHold:{...drilldowns.onHold,priority:'urgent'}}}]){
    assert.throws(()=>verifyDispatchMetrics({...result,...change},asOf));
  }
});
test('shares distinguish open tickets from all tickets and a zero denominator from a real zero percent',()=>{
  const metric=k=>dispatchMetrics.find(m=>m.key===k);
  assert.equal(metricShare(metric('closed'),counts),'25% of all tickets');
  assert.equal(metricShare(metric('overdue'),counts),'33.3% of open tickets');
  assert.equal(metricShare(metric('urgent'),{...counts,urgent:0}),'0% of open tickets');
  const empty=Object.fromEntries(Object.keys(counts).map(k=>[k,0]));
  assert.equal(metricShare(metric('overdue'),empty),'— · no open tickets');
  assert.equal(metricShare(metric('closed'),empty),'— · no tickets');
  assert.equal(verifyDispatchMetrics({asOf,drilldowns,counts:empty},asOf).counts.total,0);
});
