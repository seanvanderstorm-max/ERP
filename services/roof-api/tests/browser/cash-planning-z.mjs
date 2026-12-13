import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {billingCommand} from '../../dist/src/billing/service.js';
import {approveCashSnapshot} from '../../dist/tests/helpers/fixture-cash-close.js';
import {cashDocumentActual} from '../../dist/tests/helpers/fixture-cash-actual.js';
import {forecastInvoice} from '../../dist/tests/helpers/fixture-cash-invoice.js';
import {act,base,choice,choosePlan} from './cash-planning-driver.mjs';
import {onClose} from './cash-planning-close.mjs';

export async function verify(harness){
  return onClose(harness,async(f,s)=>{
    const native=await forecastInvoice(f.db,'2026-01-07');
    const invoice=(await f.get(base+'/sources?kind=invoice&jobId='+native.jobId)).json().items.find(r=>r.id===native.invoice.id);
    const ready=await f.saveCash('plan_invoice_receipt',{invoice:invoice.pin,date:'2026-01-14',confidence:'expected'},s.outlay);
    const {snapshot}=await approveCashSnapshot(f,ready),{actual}=await cashDocumentActual(f,snapshot,s.statement);
    return {actual,snapshot,invoice,native};
  },async({f,team,active,actual,snapshot,statement,revisedStatement,invoice,native})=>{
    const draft=await act(team,'prepare_forecast_reconciliation',{snapshot:choice(snapshot.sha256),reason:'Compare available actuals to the approved 13 weeks.'});
    const packet=draft.result.packet;
    assert.deepEqual(packet.counts,{weeks:13,observed:1,missing:12,differences:1});
    assert.equal(packet.dueMissingCount,12);assert.equal(packet.futureCount,0);
    for(const kind of ['approved_forecast','forecast_basis','approved_actual','original_statement','forecast_line','native_forecast_source','forecast_opening'])assert.ok(packet.sources.some(s=>s.kind===kind),kind);
    const opening=packet.sources.find(s=>s.kind==='forecast_opening');
    assert.equal(opening.openingCents,'100000');assert.equal(opening.observation.revision,1);assert.equal(opening.review.sha256,active.sha256);
    assert.deepEqual(packet.sources.find(s=>s.kind==='original_statement').source,statement);
    const lines=packet.sources.filter(s=>s.kind==='forecast_line');assert.deepEqual(lines.map(l=>l.amountCents).sort(),['40000','54000','60000']);
    const earning=packet.sources.find(s=>s.kind==='native_forecast_source'&&s.source.id===invoice.id);assert.equal(earning.source.sha256,invoice.pin.sha256);
    const review={packet:choice(draft.sha256),decision:'acknowledge_differences',reason:'January is $25 below forecast and twelve weeks have no observed actuals.'};
    await act(team,'review_forecast_reconciliation',review,{status:409});
    const reviewer=await harness.login('controller');await choosePlan(reviewer,active.planId);
    await act(reviewer,'review_forecast_reconciliation',{...review,decision:'confirm_matched'},{status:409});
    const approved=await act(reviewer,'review_forecast_reconciliation',review);
    const verify=async()=>{
      const [response]=await Promise.all([reviewer.page.waitForResponse(r=>new URL(r.url()).pathname===base+'/'+active.planId+'/reconciliation/'+approved.revision),
        reviewer.page.getByRole('button',{name:'Reproduce reviewed forecast',exact:true}).click()]);
      assert.equal(response.status(),200,await response.text());return response.json();
    };
    const first=await verify();assert.equal(first.packetSha256,packet.packetSha256);assert.equal(first.verified,true);
    const table=reviewer.page.getByRole('table',{name:'Reproduced weekly evidence'});await table.waitFor();assert.equal(await table.locator('tbody tr').count(),13);
    const firstWeek=await table.locator('tbody tr').first().innerText();assert.ok(firstWeek.includes('1,200.00')&&firstWeek.includes('1,175.00'),firstWeek);
    const evidence=reviewer.page.getByRole('region',{name:'Reproduced forecast evidence'});
    await evidence.getByText(/1 week observed · 12 weeks past due and missing · 0 weeks not yet due · 1 week with differences/).waitFor();
    await evidence.getByText('Supporting records ('+packet.sources.length+')',{exact:true}).click();
    for(const source of [snapshot,actual,statement,invoice.pin])await evidence.getByText(source.sha256,{exact:true}).first().waitFor();
    const openRecord=evidence.locator('li').filter({has:reviewer.page.getByText('Opening balance',{exact:true})});
    assert.ok((await openRecord.innerText()).includes('1,000.00'));assert.ok((await openRecord.innerText()).includes(opening.observation.sha256));
    await reviewer.page.setViewportSize({width:390,height:844});
    const geometry=await evidence.evaluate(node=>({right:node.getBoundingClientRect().right,viewport:window.innerWidth,
      clipped:[...node.querySelectorAll('dd')].filter(el=>el.getBoundingClientRect().height&&el.scrollWidth>el.clientWidth+1).length}));
    assert.ok(geometry.right<=geometry.viewport+1,JSON.stringify(geometry));assert.equal(geometry.clipped,0,'The evidence fingerprints should wrap on a phone.');
    await billingCommand(f.db.pool,native.f.writer,'revise',{reason:'Subsequent invoice amendment on a separate source.'},randomUUID(),native.invoice.id,3);
    await billingCommand(f.db.pool,native.f.writer,'update',{data:native.f.invoiceData(native.basis,'INV-BILLING-1','60000','4800')},randomUUID(),native.invoice.id,4);
    await native.f.acceptBilling(native.invoice.id,5,'amended-after-review');
    const available=(await f.get(base+'/sources?kind=invoice&jobId='+native.jobId)).json().items.find(row=>row.id===native.invoice.id);
    assert.equal(available.amountCents,'64800');assert.notEqual(available.pin.sha256,invoice.pin.sha256);
    const changed=await cashDocumentActual(f,approved,revisedStatement,actual);
    const fresh=await f.saveCash('prepare_forecast_reconciliation',{snapshot:{id:snapshot.planId,revision:snapshot.revision,sha256:snapshot.sha256},reason:'Compare the revised observation.'},changed.actual);
    assert.notEqual(fresh.result.packet.packetSha256,packet.packetSha256);assert.equal(fresh.result.packet.rows[0].variance.endingCents,'-2000');
    assert.deepEqual(await verify(),first);
    return 'independently reviewed one observed difference and twelve missing weeks, opened the native $540 invoice and source fingerprints on a phone-width screen, and reproduced the original $25 variance after a correction changed it to $20.';
  });
}
