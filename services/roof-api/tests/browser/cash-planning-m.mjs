import assert from 'node:assert/strict';
import {act,expectWeeks} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';
import {checkedRow} from './cash-planning-projection.mjs';

export async function verify(harness){
  return onPlan(harness,async()=>null,async({opening,team,startOn})=>{
    const draw={reference:'Quarterly draw',owner:'Owner A',date:'2026-01-28',amountCents:'150000',reason:'Documented distribution decision.'};
    await act(team,'plan_owner_distribution',draw);await act(team,'plan_owner_distribution',draw,{status:409});
    await act(team,'plan_owner_distribution',{...draw,owner:'Owner B',amountCents:'50000'});
    const d=await expectWeeks(team,opening.planId,startOn,'0',{4:['0','200000']});
    assert.deepEqual(d.plan.lines.map(l=>l.source.owner).sort(),['Owner A','Owner B']);assert.ok(d.plan.lines.every(l=>l.sourceKind==='owner_distribution'));
    await checkedRow(team,4,'0','0','200000','-200000');
    return 'planned $1,500 and $500 draws for two different owners under the same distribution reference, retained their separate names and rejected a repeated recipient payment.';
  });
}
