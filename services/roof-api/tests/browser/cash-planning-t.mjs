import assert from 'node:assert/strict';
import {act,base,choice,choosePlan,read} from './cash-planning-driver.mjs';
import {manual,onPlan} from './cash-planning-factory.mjs';

export async function verify(harness){
  return onPlan(harness,async(f,opening)=>{
    const deposit=await f.saveCash('add_manual_cash',manual('Deposit','2026-01-06','inflow','60000'),opening);
    return f.saveCash('add_manual_cash',manual('Supplies','2026-01-07','outflow','40000'),deposit);
  },async({team,opening})=>{
    const data={label:'Published operating baseline',reason:'Reviewed deposits and crew payments.'};
    const prepared=await act(team,'prepare_forecast_snapshot',data);
    assert.equal(prepared.result.facts.weeks.length,13);assert.equal(prepared.result.facts.weeks[0].endingCents,'20000');
    const approval={snapshot:choice(prepared.sha256),reason:'Independently checked the weekly balances.'};
    await act(team,'approve_forecast_snapshot',approval,{status:409});
    const reviewer=await harness.login('controller');await choosePlan(reviewer,opening.planId);
    const approved=await act(reviewer,'approve_forecast_snapshot',approval);
    assert.equal(approved.result.projectionSha256,prepared.result.projectionSha256);assert.notEqual(prepared.actor,approved.actor);
    await team.page.reload();await team.page.getByRole('button',{name:'Cash forecast',exact:true}).click();await choosePlan(team,opening.planId);
    await act(team,'add_manual_cash',manual('Later payroll edit','2026-01-08','outflow','5000'));
    const history=await read(team,base+'/'+opening.planId);
    assert.equal(history.plan.weeks[0].endingCents,'15000');assert.deepEqual(history.history.find(v=>v.sha256===prepared.sha256).result.facts,prepared.result.facts);
    return 'sealed all thirteen weeks with $200 closing cash, rejected self-approval, independently approved the exact baseline and reproduced its original figures after a later $50 payment edit.';
  });
}
