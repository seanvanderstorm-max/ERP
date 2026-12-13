import assert from 'node:assert/strict';
import {act,recordedScreen} from './operating-budgets-driver.mjs';
import {actualCase} from './operating-budgets-actuals.mjs';

export async function verify(harness){
  const {session,sample}=await actualCase(harness,'CA');
  const event=await act(session,'compare_month',sample);
  const income=event.result.rows.find(r=>r.account==='4000');
  const materials=event.result.rows.find(r=>r.account==='5000');
  assert.deepEqual([income.actualCents,income.budgetCents,income.varianceCents,income.effect],['37500','124001','-86501','unfavorable']);
  assert.deepEqual([materials.varianceCents,materials.profitImpactCents,materials.effect],['-60000','60000','favorable']);
  assert.equal(event.result.actualNetIncomeCents,'37500');
  await recordedScreen(session,event);
  return 'compared January’s $375 revenue with the $1,240.01 plan, identified the $865.01 income shortfall, and classified $600 less materials expense as favorable.';
}
