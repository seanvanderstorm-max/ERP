import assert from 'node:assert/strict';
import {forecastDocument} from '../../dist/tests/helpers/fixture-cash-document.js';
import {act,expectWeeks} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';
import {checkedRow} from './cash-planning-projection.mjs';

export async function verify(harness){
  return onPlan(harness,f=>forecastDocument(f),async({opening,team,scenario:s,startOn})=>{
    const dues={reference:'Truck note',installment:'Feb payment',date:'2026-02-03',principalCents:'120000',interestCents:'9500',evidence:s.pin,reason:'Supported amortization statement.'};
    await act(team,'plan_debt_service',{...dues,principalCents:'0',interestCents:'0'},{status:400});
    const saved=await act(team,'plan_debt_service',dues);assert.equal(saved.result.totalCents,'129500');
    await act(team,'plan_debt_service',dues,{status:409});
    const d=await expectWeeks(team,opening.planId,startOn,'0',{5:['0','129500']});
    assert.deepEqual(d.plan.lines.map(l=>[l.sourceKind,l.amountCents]).sort(),[['debt_interest','9500'],['debt_principal','120000']]);
    await checkedRow(team,5,'0','0','129500','-129500');
    return 'entered a documented truck payment with $1,200 principal and $95 interest, displayed one $1,295 weekly cash outlay and refused both an empty installment and duplicate use.';
  });
}
