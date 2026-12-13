import assert from 'node:assert/strict';
import {forecastDocument} from '../../dist/tests/helpers/fixture-cash-document.js';
import {act,expectWeeks} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';
import {checkedRow} from './cash-planning-projection.mjs';
import {payroll} from './cash-planning-payroll.mjs';

export async function verify(harness){
  return onPlan(harness,f=>forecastDocument(f),async({opening,team,scenario:s,startOn})=>{
    const data=payroll(s.pin);
    await act(team,'schedule_payroll',{...data,payDate:'2026-01-08'},{status:400});
    const saved=await act(team,'schedule_payroll',data);
    assert.deepEqual(saved.data.evidence,s.pin);
    await act(team,'schedule_payroll',data,{status:409});
    const d=await expectWeeks(team,opening.planId,startOn,'0',{1:['0','450000']});
    assert.equal(d.plan.lines.length,1);assert.equal(d.plan.lines[0].source.withholdingCents,'80000');assert.equal(d.plan.lines[0].source.employerTaxCents,'32000');
    await checkedRow(team,1,'0','0','450000','-450000');
    return 'scheduled $4,500 net payroll from a private approved run, retained $800 withholding and $320 employer taxes for their remittance dates, and rejected an early or duplicate payday.';
  });
}
