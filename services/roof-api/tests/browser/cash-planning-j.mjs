import assert from 'node:assert/strict';
import {forecastDocument} from '../../dist/tests/helpers/fixture-cash-document.js';
import {act,base,choice,expectWeeks} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';
import {checkedRow} from './cash-planning-projection.mjs';
import {payroll} from './cash-planning-payroll.mjs';

export async function verify(harness){
  return onPlan(harness,async(f,opening)=>{
    const doc=await forecastDocument(f);
    await f.saveCash('schedule_payroll',payroll(doc.pin),opening);
    return {doc,line:(await f.get(base+'/'+opening.planId)).json().plan.lines[0]};
  },async({opening,team,scenario:s,startOn})=>{
    const withholding={payroll:choice(s.line.id),kind:'employee_withholding',date:'2026-01-16',amountCents:'80000',reason:'Approved federal payroll deposit.'};
    const paid=await act(team,'schedule_payroll_remittance',withholding);assert.equal(paid.result.remainingCents,'0');
    await act(team,'schedule_payroll_remittance',{...withholding,amountCents:'1'},{status:409});
    await act(team,'schedule_payroll_remittance',{...withholding,kind:'employer_tax',date:'2026-01-22',amountCents:'32000'});
    const tax={reference:'Texas external tax notice',date:'2026-01-23',amountCents:'7300',evidence:s.doc.pin,reason:'Separate supported operating tax amount.'};
    await act(team,'schedule_tax_remittance',tax);await act(team,'schedule_tax_remittance',tax,{status:409});
    await expectWeeks(team,opening.planId,startOn,'0',{1:['0','450000'],2:['0','80000'],3:['0','39300']});
    await checkedRow(team,3,'-530000','0','39300','-569300');
    return 'placed $800 employee withholding, $320 employer tax and a separate $73 tax notice into their actual payment weeks, refused a one-cent duplicate and preserved the original take-home payroll.';
  });
}
