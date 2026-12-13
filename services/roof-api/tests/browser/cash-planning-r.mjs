import assert from 'node:assert/strict';
import {forecastInvoice} from '../../dist/tests/helpers/fixture-cash-invoice.js';
import {act,base,choice,expectWeeks,read} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';

export async function verify(harness){
  return onPlan(harness,async(f,open)=>{
    const s=await forecastInvoice(f.db,'2026-01-07'),list=async kind=>(await f.get(base+'/sources?kind='+kind+'&jobId='+s.jobId)).json().items;
    const inv=(await list('invoice'))[0],doc=(await list('document'))[0];
    await f.saveCash('plan_invoice_receipt',{invoice:inv.pin,date:'2026-01-08',confidence:'expected'},open);
    return {doc,line:(await f.get(base+'/'+open.planId)).json().plan.lines[0]};
  },async({team,opening,startOn,scenario:s})=>{
    await act(team,'hold_mortgage_receipt',{line:choice(s.line.id),heldCents:'30000',releaseDate:'2026-01-20',reason:'Mortgage endorsement pending.'});
    const d=await expectWeeks(team,opening.planId,startOn,'0',{1:['24000','0']});
    assert.equal(d.plan.weeks[2].scenarioEndingCents,'54000');const pending=d.plan.lines.find(l=>l.hold?.state==='conditional');
    await act(team,'release_mortgage_receipt',{line:choice(pending.id),date:'2026-01-22',evidence:s.doc,reason:'Received dated lender endorsement.'});
    const result=await expectWeeks(team,opening.planId,startOn,'0',{1:['24000','0'],3:['30000','0']});
    assert.equal(result.plan.lines.filter(l=>l.hold?.state==='released').length,1);
    const form=await read(team,base+'/forms');assert.ok(form.forms.find(x=>x.action==='release_mortgage_receipt'));
    return 'kept the mortgage-held $300 out of usable cash, showed the remaining $240, and restored the supported $300 receipt only after selecting a document from the same job.';
  });
}
