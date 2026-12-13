import assert from 'node:assert/strict';
import {forecastInvoice} from '../../dist/tests/helpers/fixture-cash-invoice.js';
import {act,base,choice,expectWeeks,read} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';
import {documentField} from './cash-planning-documents.mjs';
import {checkedRow} from './cash-planning-projection.mjs';

export async function verify(harness){
  return onPlan(harness,async f=>forecastInvoice(f.db,'2026-01-07'),async({opening,team,scenario:s,startOn})=>{
    const source=async kind=>(await read(team,base+'/sources?kind='+kind+'&jobId='+s.jobId)).items;
    const a=(await source('milestone'))[0],proof=(await source('document'))[0],m=a.milestones[0];
    assert.equal(m.availableCents,'54000');
    const data={authority:choice(a.id,s.jobId),milestoneKey:choice(m.key),date:'2026-01-21',amountCents:'54000',fundingEvidence:proof,reason:'Funding authorization covers only the unbilled contract balance.'};
    await act(team,'plan_funded_milestone',{...data,amountCents:'54001'},{status:409,extra:documentField});
    const e=await act(team,'plan_funded_milestone',data,{extra:documentField});
    assert.equal(e.data.fundingEvidence.sha256,proof.sha256);
    const invoice=(await source('invoice')).find(l=>l.id===s.invoice.id);
    await act(team,'plan_invoice_receipt',{invoice:choice(invoice.id,s.jobId),date:'2026-01-13',confidence:'expected'});
    const draft=(await s.f.createBilling('invoice',s.f.invoiceData(s.basis,'BROWSER-FUNDED-SECOND','20000','1600'),'browser-funded-second')).result.record;
    await s.f.acceptBilling(draft.id);
    await act(team,'plan_invoice_receipt',{invoice:choice(draft.id,s.jobId),date:'2026-01-13',confidence:'expected'});
    const after=await expectWeeks(team,opening.planId,startOn,'0',{2:['75600','0'],3:['32400','0']});
    assert.equal(after.plan.lines.find(l=>l.sourceKind==='milestone').amountCents,'32400');await checkedRow(team,3,'75600','32400','0','108000');
    return 'linked the dated funding document to $540 of unbilled scope, refused a one-cent excess, and replaced $216 of the forecast milestone with its newly accepted invoice exactly once.';
  });
}
