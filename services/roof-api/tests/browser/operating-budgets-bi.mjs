import assert from 'node:assert/strict';
import {act,recordedScreen} from './operating-budgets-driver.mjs';
import {runCase} from './operating-budgets-scenario.mjs';

export const verify=harness=>runCase(harness,'plan_revenue_units',async({session,sample,event})=>{
  assert.deepEqual(event.result.line.monthlyCents,Array(12).fill('100000'));
  assert.equal(event.result.line.annualCents,'1200000');
  const measured=await act(session,'plan_revenue_units',{...sample,line:'SQUARES',label:'Measured roof squares',
    fromMonth:'2026-02',throughMonth:'2026-02',units:'2.375',unitPriceCents:'1999',reason:'Price the measured roof squares to the nearest cent.'});
  assert.deepEqual(measured.result.line.monthlyCents,['0','4748',...Array(10).fill('0')]);
  assert.equal(measured.result.line.annualCents,'4748');
  await recordedScreen(session,measured);
  return 'budgeted ten $100 reroofs per month and priced 2.375 measured squares at $19.99 per square as $47.48 in February only.';
});
