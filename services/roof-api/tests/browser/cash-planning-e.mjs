import assert from 'node:assert/strict';
import {act,base,choice,expectWeeks} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';
import {checkedRow} from './cash-planning-projection.mjs';
import {plannedPromise} from './cash-planning-receivables.mjs';

export async function verify(harness){
  return onPlan(harness,async(f,opening)=>{
    const s=await plannedPromise(f,opening);
    const l=s.line;
    await f.saveCash('retime_collection_promise',{line:{id:l.id,revision:l.revision,sha256:l.sha256},promise:s.promise.pin,reason:'Carrier confirmed its date.'},s.head);
    const lines=(await f.get(base+'/'+opening.planId)).json().plan.lines;
    return {...s,line:lines.find(row=>!row.promise)};
  },async({opening,team,scenario:s,startOn})=>{
    const data={line:choice(s.line.id),carrierCents:'30000',carrierDate:'2026-01-22',homeownerDate:'2026-01-28',reason:'Owner and carrier confirmed separate settlement dates.'};
    await act(team,'split_invoice_payers',{...data,carrierCents:'45000'},{status:409});
    const split=await act(team,'split_invoice_payers',data);
    assert.equal(split.result.homeownerCents,'14000');
    const detail=await expectWeeks(team,opening.planId,startOn,'0',{2:['10000','0'],3:['30000','0'],4:['14000','0']});
    assert.equal(detail.plan.lines.length,3);assert.equal(detail.plan.lines.find(l=>l.promise).amountCents,'10000');
    assert.deepEqual(detail.plan.lines.filter(l=>!l.promise).map(l=>[l.payer,l.amountCents]).sort(),[['carrier','30000'],['homeowner','14000']]);
    await checkedRow(team,4,'40000','14000','0','54000');
    return 'protected the existing $100 carrier promise, divided the remaining invoice into $300 carrier and $140 homeowner receipts on different weeks, and refused an excessive split.';
  });
}
