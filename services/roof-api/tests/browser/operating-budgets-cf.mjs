import assert from 'node:assert/strict';
import {act,recordedScreen} from './operating-budgets-driver.mjs';
import {actualCase} from './operating-budgets-actuals.mjs';
import {openBudget} from './operating-budgets-scenario.mjs';

export async function verify(harness){
  const {session,admin,sample,head,events}=await actualCase(harness,'CF');
  await openBudget(admin,head.workbookId);
  await act(admin,'approve_outlook',sample,{status:409});
  const event=await act(session,'approve_outlook',sample);
  assert.notEqual(event.actor,events.CE.actor);assert.equal(event.result.reportSha256,events.CD.result.reportSha256);
  assert.equal(event.result.explanations.length,1);
  assert.ok(event.result.unexplained.some(r=>r.account==='5000'));
  assert.equal(event.result.netIncomeCents,events.CD.result.netIncomeCents);
  await recordedScreen(session,event);
  return 'blocked the preparer from approving the outlook, then retained an independent approval with its exact report, the documented sales difference and remaining unexplained differences.';
}
