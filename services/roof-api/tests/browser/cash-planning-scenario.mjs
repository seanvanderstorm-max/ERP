import {base,choosePlan} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';

export function onScenario(harness,setup,work){
  return onPlan(harness,async(f,open)=>{
    const head=await setup(f,open);const fork=await f.saveCash('fork_cash_scenario',{title:'Adverse conditions',reason:'Evaluating one uncertain payment assumption.'},head);
    const lines=(await f.get(base+'/'+fork.planId)).json().plan.lines;
    return {head,fork,lines};
  },async ctx=>{await choosePlan(ctx.team,ctx.scenario.fork.planId);return work(ctx);});
}
