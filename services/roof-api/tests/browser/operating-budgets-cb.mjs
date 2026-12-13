import assert from 'node:assert/strict';
import {createBudgetActualSeal} from '../../dist/tests/helpers/fixture-budget-seal.js';
import {act,pin,recordedScreen} from './operating-budgets-driver.mjs';
import {openBudget} from './operating-budgets-scenario.mjs';
import {actualCase,firstMonth,secondMonth} from './operating-budgets-actuals.mjs';

export async function verify(harness){
  const {session,sample,ops,admin,reviewer}=await actualCase(harness,'CB');
  const event=await act(session,'compare_year_to_date',sample);
  assert.deepEqual(event.result.coveredMonths,[firstMonth]);assert.deepEqual(event.result.missingMonths,[secondMonth]);
  assert.equal(event.result.complete,false);assert.equal(event.result.actualNetIncomeCents,'37500');
  assert.notEqual(event.result.budgetNetIncomeCents,event.result.fullPeriodBudgetNetIncomeCents);
  await recordedScreen(session,event);
  const blank=await ops.save('create_budget',{title:'Fresh company coverage check',startMonth:firstMonth,reason:'Start a new fiscal plan with zero activity.'});
  const calculated=await ops.save('calculate_budget',{reason:'Confirm the empty baseline.'},blank);
  const submitted=await ops.save('submit_budget',{report:pin(calculated),reason:'Submit the zero budget for independent review.'},calculated);
  const approved=await ops.save('approve_budget',{submission:pin(submitted),reason:'Independently accept the genuine zero starting plan.'},submitted,'reviewer');
  await openBudget(session,approved.workbookId);
  const empty=await act(session,'compare_year_to_date',{...sample,throughMonth:firstMonth});
  assert.equal(empty.result.actualNetIncomeCents,null);
  const noCoverage=await recordedScreen(session,empty);assert.match(await noCoverage.innerText(),/Awaiting actuals/);
  const seal=await createBudgetActualSeal(harness.db,admin.ctx,reviewer.ctx,{month:firstMonth,balances:[]});
  await ops.save('attach_sealed_actuals',{month:firstMonth,seal:seal.groupPin,reason:'Independently confirmed no real activity in the new company.'},empty);
  await openBudget(session,approved.workbookId);
  const covered=await act(session,'compare_year_to_date',{...sample,throughMonth:firstMonth});
  assert.equal(covered.result.complete,true);assert.equal(covered.result.actualNetIncomeCents,'0');
  const coverage=await recordedScreen(session,covered);
  assert.doesNotMatch(await coverage.innerText(),/Awaiting actuals/);assert.match(await coverage.innerText(),/\$0\.00/);
  return 'reported $375 of January earnings with February missing, displayed awaiting actuals for a fresh company, and then showed a true $0.00 after its independent zero close.';
}
