import assert from 'node:assert/strict';
import {forecastDocument} from '../../dist/tests/helpers/fixture-cash-document.js';
import {act,expectWeeks} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';
import {checkedRow} from './cash-planning-projection.mjs';

export async function verify(harness){
  return onPlan(harness,f=>forecastDocument(f),async({opening,team,scenario:s,startOn})=>{
    const deposit={reference:'Lift purchase',assetName:'Roofing lift',installment:'Deposit',date:'2026-01-07',amountCents:'125000',evidence:s.pin,reason:'Supplier purchase schedule supports the staged payments.'};
    const balance={...deposit,installment:'Delivery balance',date:'2026-02-03',amountCents:'375000'};
    await act(team,'plan_capital_installment',deposit);await act(team,'plan_capital_installment',balance);
    await act(team,'plan_capital_installment',deposit,{status:409});
    const d=await expectWeeks(team,opening.planId,startOn,'0',{1:['0','125000'],5:['0','375000']});
    assert.equal(d.plan.lines.filter(l=>l.sourceKind==='capital').length,2);
    assert.ok(d.plan.lines.every(l=>l.source.evidence.sha256===s.pin.sha256));
    await checkedRow(team,5,'-125000','0','375000','-500000');
    return 'split one documented equipment acquisition into a $1,250 deposit and $3,750 delivery balance four weeks later and blocked duplicate use of the same installment.';
  });
}
