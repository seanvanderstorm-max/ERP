import assert from 'node:assert/strict';
import {act,recordedScreen} from './operating-budgets-driver.mjs';
import {actualCase} from './operating-budgets-actuals.mjs';

export async function verify(harness){
  const {session,sample,events}=await actualCase(harness,'CE');
  const event=await act(session,'explain_variance',sample);
  assert.equal(event.result.explanation,sample.explanation);assert.equal(event.result.varianceCents,'-86501');
  assert.equal(event.result.outlook.sha256,events.CD.sha256);
  assert.equal(event.result.actualCents,'37500');assert.equal(event.result.budgetCents,'124001');
  await recordedScreen(session,event);
  return 'attached the controller’s explanation to January’s $865.01 revenue shortfall and verified it retained the original actual amount, budget and precise outlook edition.';
}
