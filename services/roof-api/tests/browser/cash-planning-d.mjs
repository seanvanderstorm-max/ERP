import assert from 'node:assert/strict';
import {act,choice,expectWeeks} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';
import {checkedRow} from './cash-planning-projection.mjs';
import {plannedPromise} from './cash-planning-receivables.mjs';

export async function verify(harness){
  return onPlan(harness,plannedPromise,async({opening,team,scenario:s,startOn})=>{
    const data={line:choice(s.line.id),promise:choice(s.promise.id),reason:'Carrier confirmed its next-week remittance.'};
    const saved=await act(team,'retime_collection_promise',data);
    assert.deepEqual(saved.data.promise,s.promise.pin);
    await act(team,'retime_collection_promise',data,{status:409});
    const detail=await expectWeeks(team,opening.planId,startOn,'0',{1:['44000','0'],2:['10000','0']});
    assert.equal(detail.plan.lines.length,2);
    assert.equal(detail.plan.lines.find(l=>l.promise?.id===s.promise.id).date,s.promise.date);
    await checkedRow(team,1,'0','44000','0','44000');await checkedRow(team,2,'44000','10000','0','54000');
    return 'retimed the independently documented $100 carrier promise from a $540 open invoice, left $440 at its original date and rejected a second application of the promise.';
  });
}
