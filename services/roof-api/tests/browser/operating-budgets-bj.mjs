import assert from 'node:assert/strict';
import {act,recordedScreen} from './operating-budgets-driver.mjs';
import {runCase} from './operating-budgets-scenario.mjs';

export const verify=harness=>runCase(harness,'plan_direct_cost',async({session,sample,event,events})=>{
  assert.deepEqual(event.result.line.monthlyCents,Array(12).fill('60000'));
  assert.equal(event.result.line.annualCents,'720000');
  await act(session,'plan_revenue_units',{...events.P9BI.data,line:'SQUARES',label:'Measured roofing volume',
    fromMonth:'2026-02',throughMonth:'2026-02',units:'2.375',unitPriceCents:'1999',reason:'Carry fractional squares through to materials.'});
  const cost=await act(session,'plan_direct_cost',{...sample,line:'MEMBRANE',lineRef:'SQUARES',unitCostCents:'1255',
    reason:'Cost the 2.375 squares from the source plan at $12.55 each.'});
  assert.deepEqual(cost.result.line.monthlyCents,['0','2981',...Array(10).fill('0')]);
  await recordedScreen(session,cost);
  return 'verified $600 monthly materials on whole reroof jobs and $29.81 of materials on 2.375 fractional squares at $12.55 per square.';
});
