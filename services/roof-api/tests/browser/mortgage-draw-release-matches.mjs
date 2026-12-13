import assert from 'node:assert/strict';
import {createMortgageCase,readMortgageCase,releaseHeldCheck} from './mortgage-case-fixture.mjs';
import {addDraw} from './mortgage-draw-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyDrawReleaseMatches(page,fixture){
  const s=await createMortgageCase(page,fixture),a=await addDraw(page,s,{reference:'RIDGE',amount:'100.00',lender:'Synthetic lender',
    conditions:'Documented ridge labor',source:'Authorized draw schedule 51'}),b=await addDraw(page,s,{reference:'DECK',amount:'150.00',
    lender:'Synthetic lender',conditions:'Decking inspection',source:'Authorized draw schedule 52'});
  const release=await releaseHeldCheck(page,s.checks,fixture,s.initial,'L-125','125.00');
  const second=await releaseHeldCheck(page,s.checks,fixture,release,'L-050','50.00');
  await readMortgageCase(page,s.checks,s.base);
  const matches=d=>d.article.getByRole('region',{name:'Draw release matches for '+d.reference,exact:true});
  const saveButton=panel=>button(panel,'Save draw release match');
  async function enter(draw,original,value,kind,source){
    const panel=matches(draw);
    await panel.getByRole('button',{name:/^(Browse|Refresh) check releases$/}).click();
    await panel.getByRole('combobox',{name:'Released check amount',exact:true}).selectOption(original.sha256);
    await panel.getByLabel('Match amount (USD)',{exact:true}).fill(value);
    await panel.getByRole('combobox',{name:'Draw match type',exact:true}).selectOption(kind);
    await panel.getByLabel('Draw match source',{exact:true}).fill(source);
    return panel;
  }
  const firstPanel=await enter(a,release,'60.00','partial','Lender credit memo 61');
  let committed;
  const handle=async route=>{
    const request=route.request();
    if(committed||request.method()!=='POST'||request.postDataJSON().action!=='match_draw_release')return route.continue();
    const real=await route.fetch();assert.equal(real.status(),201,await real.text());
    committed=(await real.json()).event;
    await route.fulfill({status:503,json:{message:'Synthetic acknowledgement was lost.'}});
  };
  const url=new URL(s.base,page.url()).href;
  await page.route(url,handle);
  try{
    const [lost]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===url),saveButton(firstPanel).click()]);
    assert.equal(lost.status(),503);
    const retry=firstPanel.getByRole('button',{name:/Retry exact.*match/i});
    const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===url),retry.click()]);
    assert.equal(r.status(),200,await r.text());const replay=await r.json();
    assert.equal(replay.replayed,true);assert.equal(replay.event.sha256,committed.sha256);
  }finally{await page.unroute(url,handle);}
  const secondPanel=await enter(b,release,'65.00','partial','Lender credit memo 62');
  await savedCommand(page,s.base,()=>saveButton(secondPanel).click());
  const finish=await enter(a,second,'20.00','final','Final ridge draw memo');
  const {event:final}=await savedCommand(page,s.base,()=>saveButton(finish).click());
  const current=async()=>(await readMortgageCase(page,s.checks,s.base)).report;
  const report=await current(),row=report.draws.items.find(d=>d.drawId===a.id);
  assert.equal(report.drawMatches.items.length,3);assert.equal(row.matchedCents,'8000');assert.equal(row.remainingCents,'2000');
  assert.equal(row.availableToMatchCents,'0');assert.equal(row.finalMatch.sha256,final.sha256);
  assert.equal(report.draws.items.find(d=>d.drawId===b.id).matchedCents,'6500');
  assert.equal(report.currentCheck.sha256,second.sha256);assert.equal(report.currentCheck.remainingCents,'132501');
  const article=firstPanel.getByRole('article',{name:'Draw release match L-050',exact:true});
  await button(article,'Void draw release match').click();
  await article.getByLabel('Match void reason',{exact:true}).fill('Lender clarified that the ridge draw is still open.');
  await article.getByLabel('Match void source',{exact:true}).fill('Written correction R-65');
  await savedCommand(page,s.base,()=>button(article,'Save voided draw match').click());
  const revised=await current(),opened=revised.draws.items.find(d=>d.drawId===a.id);
  assert.equal(opened.matchedCents,'6000');assert.equal(opened.remainingCents,'4000');assert.equal(opened.availableToMatchCents,'4000');
  assert.equal(opened.finalMatch,null);assert.equal(revised.currentCheck.sha256,second.sha256);
  assert.equal(revised.drawMatches.items.filter(d=>d.status==='recorded').length,2);
  console.log('P7IQ signed-in Chromium split a real $125 release across two draws, retried a committed match after a lost acknowledgement without double counting, and corrected a separate final match to reopen unused authority without changing the original held-check releases.');
}
