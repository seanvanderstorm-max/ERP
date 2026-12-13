import assert from 'node:assert/strict';
import {createMortgageCase,readMortgageCase} from './mortgage-case-fixture.mjs';
import {addDraw} from './mortgage-draw-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyLenderDraws(page,fixture){
  const s=await createMortgageCase(page,fixture),day=fixture.claim.data.lossDate;
  const first=await addDraw(page,s,{reference:'START-1',lender:'Synthetic North lender',conditions:'Lender requires permit.\nSupply dated materials receipt.',
    amount:'1200.11',date:day,source:'Lender approved draw table row 1'});
  const second=await addDraw(page,s,{reference:'FINAL-2',lender:'Synthetic North lender',conditions:'Provide completion inspection.',
    amount:'700.05',source:'Lender approved draw table row 2'});
  const zero=await addDraw(page,s,{reference:'HOLD-3',lender:'Another mortgage lender',conditions:'No payment until terms are updated.',
    amount:'0.00',source:'Written draw freeze'});
  const before=(await readMortgageCase(page,s.checks,s.base)).report;
  assert.equal(before.draws.count,3);assert.equal(before.draws.items.find(i=>i.drawId===zero.id).maximumCents,'0');
  assert.equal(before.draws.items.find(i=>i.drawId===second.id).termsDate,null);
  assert.ok(BigInt(first.event.data.maximumCents)+BigInt(second.event.data.maximumCents)>BigInt(before.currentCheck.faceCents));
  assert.equal(before.currentCheck.remainingCents,'150001');
  await button(first.article,'Revise draw terms').click();
  const updatedTerms='Lender requires a permit.\nInspector must also sign the roof diagram.';
  const fields={'Revised lender name':'North lender servicing desk','Revised draw conditions':updatedTerms,'Revised draw maximum (USD)':'900.00',
    'Revised terms date':day,'Revised terms source':'Lender addendum 1','Draw revision reason':'Lender substituted independent inspection conditions.'};
  for(const [label,value] of Object.entries(fields)){
    const field=label==='Revised draw conditions'?first.article.getByRole('textbox',{name:/^Revised draw conditions/}):first.article.getByLabel(label,{exact:true});
    await field.fill(value);
  }
  const {event:revised}=await savedCommand(page,s.base,()=>button(first.article,'Save revised draw terms').click());
  const {report}=await readMortgageCase(page,s.checks,s.base),draw=report.draws.items.find(i=>i.drawId===first.id);
  assert.equal(draw.revisions.length,2);assert.equal(draw.originalTerms.sha256,first.event.sha256);assert.equal(draw.terms.sha256,revised.sha256);
  assert.equal(draw.revisions[0].maximumCents,'120011');assert.equal(draw.revisions[0].conditions,first.conditions);
  assert.equal(draw.maximumCents,'90000');assert.equal(draw.conditions,updatedTerms);assert.equal(draw.lenderName,'North lender servicing desk');
  assert.equal(draw.matchedCents,'0');assert.equal(draw.remainingCents,'90000');assert.equal(report.currentCheck.sha256,s.current.sha256);
  const priorSecond=before.draws.items.find(i=>i.drawId===second.id);
  assert.deepEqual(report.draws.items.find(i=>i.drawId===second.id),priorSecond);
  await first.article.getByText('North lender servicing desk',{exact:false}).first().waitFor();
  assert.ok((await first.article.innerText()).includes('$900.00'));
  assert.ok((await zero.article.innerText()).includes('$0.00'));
  console.log('P7IN signed-in Chromium recorded independently sourced lender draw caps, including an explicit zero and a missing terms date, verified their combined caps could exceed the held check without moving cash, and preserved the original conditions and cents when one draw was revised.');
}
