import assert from 'node:assert/strict';
import {forecastInvoice} from '../../dist/tests/helpers/fixture-cash-invoice.js';
import {act,choice,expectWeeks} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';
import {checkedRow,native} from './cash-planning-projection.mjs';

export async function verify(harness){
  return onPlan(harness,async(f)=>forecastInvoice(f.db,'2026-01-07'),async({opening,team,scenario:s,startOn})=>{
    const invoice=await native(team,'invoice',s.jobId,s.invoice.id);
    assert.equal(invoice.amountCents,'54000');assert.equal(invoice.pin.versionId,s.versionId);
    const data={invoice:choice(invoice.id,s.jobId),date:'2026-01-13',confidence:'expected'};
    const saved=await act(team,'plan_invoice_receipt',data);
    assert.deepEqual(saved.data.invoice,invoice.pin);
    await act(team,'plan_invoice_receipt',data,{status:409});
    const detail=await expectWeeks(team,opening.planId,startOn,'0',{2:['54000','0']});
    assert.equal(detail.plan.lines.length,1);assert.equal(detail.plan.lines[0].source.sha256,invoice.pin.sha256);
    await checkedRow(team,2,'0','54000','0','54000');
    return 'found the $540 native customer invoice for its job, selected its retained edition, forecast the open balance in week two and refused a second forecast of the same invoice.';
  });
}
