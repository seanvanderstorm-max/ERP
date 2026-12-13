import assert from 'node:assert/strict';
import {act,base,choice,choosePlan,expectWeeks,read} from './cash-planning-driver.mjs';
import {onPlan,manual} from './cash-planning-factory.mjs';

export async function verify(harness){
  return onPlan(harness,(f,open)=>f.saveCash('add_manual_cash',manual('Crew deposit','2026-01-05','inflow','20000'),open),async({opening,team,scenario:parent,startOn})=>{
    const fork=await act(team,'fork_cash_scenario',{title:'Storm contingency',reason:'Consider only the storm-sensitive job.'});
    assert.notEqual(fork.planId,opening.planId);assert.equal(fork.result.parent.sha256,parent.sha256);
    const original=(await read(team,base+'/'+fork.planId)).plan.lines[0];
    await act(team,'revise_manual_cash',{line:choice(original.id),...manual('Crew deposit, reduced','2026-01-05','inflow','18000')});
    await act(team,'add_manual_cash',manual('Storm travel','2026-01-06','outflow','3000'));
    const derived=await expectWeeks(team,fork.planId,startOn,'0',{1:['18000','3000']});assert.equal(derived.plan.scenario,true);
    await team.page.getByRole('button',{name:'Open current parent forecast',exact:true}).click();
    await act(team,'add_manual_cash',manual('Cleared receipt','2026-01-07','inflow','5000'));
    const baseline=await expectWeeks(team,opening.planId,startOn,'0',{1:['25000','0']});
    assert.ok(baseline.plan.lines.every(l=>l.label!=='Storm travel'));assert.equal(baseline.plan.lines.find(l=>l.id===original.id).sha256,original.sha256);
    await choosePlan(team,fork.planId);const after=await read(team,base+'/'+fork.planId);
    assert.equal(after.plan.weeks[0].endingCents,'15000');assert.equal(after.plan.parent.sha256,parent.sha256);
    return 'forked an independently editable storm forecast, revised the copied deposit without changing its source in the base plan, and verified distinct $150 and $250 balances after both plans received their own edit.';
  });
}
