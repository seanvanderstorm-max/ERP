import type {V} from '../../src/operating-budgets/model.js';
import {budgetFixture,budgetPin} from './fixture-budget.js';
import {actualReason} from './fixture-budget-actuals.js';

export async function operatingScenario(f:Awaited<ReturnType<typeof budgetFixture>>,head:V,baseline:V){
  const scenario=await f.saveBudget('create_scenario',{label:'Weather sensitivity',baseline:budgetPin(baseline),reason:actualReason},head);
  const source={scenario:budgetPin(scenario),reason:actualReason};
  head=await f.saveBudget('stress_sales',{...source,changeBps:'1000'},scenario);
  head=await f.saveBudget('stress_direct_cost',{...source,changeBps:'2000'},head);
  head=await f.saveBudget('stress_workforce',{...source,changeBps:'-1000'},head);
  const comparison=await f.saveBudget('compare_scenario',source,head);
  return {scenario,source,comparison};
}
