import assert from 'node:assert/strict';
import {createMortgageCase,newHeldCheck,releaseHeldCheck} from './mortgage-case-fixture.mjs';
import {addDraw} from './mortgage-draw-fixture.mjs';
import {chicagoToday} from './depreciation-filing-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyControllerExceptions(page,fixture){
  const s=await createMortgageCase(page,fixture,{partiallyReleased:true});
  const draw=await addDraw(page,s,{reference:'RIDGE-1',lender:'Synthetic lender',conditions:'Draw covers roof installation.',amount:'100.00',
    date:fixture.claim.data.lossDate,source:'Lender authorization RIDGE-1'});
  const stop=s.area.getByRole('region',{name:'Check stops and reissues',exact:true});
  await stop.getByLabel('Check stop date',{exact:true}).fill(chicagoToday());
  await stop.getByLabel('Check stop reason',{exact:true}).fill('Carrier stopped original check after a mailing error.');
  await stop.getByLabel('External evidence reference',{exact:true}).fill('Carrier stop memo ST-44');
  await savedCommand(page,s.base,()=>button(stop,'Record check stop').click());
  await button(s.checks,'Back to check register').click();
  const bounced=await newHeldCheck(page,fixture,s.checks,{reference:'RETURN-B-8',amount:'300.00'});
  await releaseHeldCheck(page,s.checks,fixture,bounced,'FULL-B-8','300.00');
  const bank=s.checks.getByRole('region',{name:'Bank-returned check',exact:true});
  await button(bank,'Open bank return record').click();await button(bank,'Record bank return').click();
  for(const [k,v] of [['Bank return date',chicagoToday()],['Returned by','Depositary bank'],['Bank return reason','Bank returned the instrument after deposit.'],
    ['Bank return source','Bank notice BN-8'],['External evidence reference','Returned check image BN-8']]){
    await bank.getByLabel(k,{exact:true}).fill(v);
  }
  const returns='/v1/claims/'+fixture.claim.id+'/held-checks/'+bounced.checkId+'/returns';
  await savedCommand(page,returns,()=>button(bank,'Save bank return').click());
  const office=await page.context().newPage();
  try{
    await office.goto(page.url());await button(office.getByRole('navigation',{name:'Main navigation'}),'Jobs').click();
    await button(office,'Controller collection exceptions').click();
    const queue=office.getByRole('region',{name:'Controller collection exceptions',exact:true});
    async function issues(kind){
      await queue.getByRole('combobox',{name:'Controller exception type',exact:true}).selectOption(kind);
      const [r]=await Promise.all([office.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/v1/collections/controller-exceptions'),
        button(queue,'Find collection exceptions').click()]);assert.equal(r.status(),200,await r.text());return (await r.json()).items;
    }
    async function inspect(row,text){
      const item=queue.getByRole('article',{name:'Controller exception '+row.title,exact:true});
      await button(item,'Open exception source').click();
      const source=office.getByRole('region',{name:'Controller exception source',exact:true});
      await source.getByText(text).first().waitFor();
      await source.getByRole('button',{name:/Back to .*exceptions/i}).click();
    }
    const first=await issues('all'),stopped=first.find(i=>i.kind==='stopped_check'),returned=first.find(i=>i.kind==='returned_check'),
      unmatched=first.find(i=>i.kind==='unmatched_draw_release'&&i.actionId===s.current.id);
    assert.equal(stopped.amountCents,'140001');assert.equal(returned.amountCents,'30000');assert.equal(unmatched.amountCents,'10000');
    await inspect(stopped,/Carrier stop memo ST-44/);await inspect(returned,/Bank notice BN-8/);await inspect(unmatched,/EARLIER-1/);
    await button(s.checks,'Back to check register').click();await button(s.checks,'Browse mortgage cases').click();await button(s.checks,'Open mortgage case '+s.reference).click();
    const matches=draw.article.getByRole('region',{name:'Draw release matches for RIDGE-1',exact:true});
    await button(matches,'Browse check releases').click();
    await matches.getByRole('combobox',{name:'Released check amount',exact:true}).selectOption(s.current.sha256);
    await matches.getByLabel('Match amount (USD)',{exact:true}).fill('60.00');
    await matches.getByRole('combobox',{name:'Draw match type',exact:true}).selectOption('partial');
    await matches.getByLabel('Draw match source',{exact:true}).fill('Lender allocation RIDGE-60');
    await savedCommand(page,s.base,()=>button(matches,'Save draw release match').click());
    const latest=await issues('unmatched_draw_release');
    assert.equal(latest.find(i=>i.actionId===s.current.id).amountCents,'4000');
    assert.equal(latest.find(i=>i.recordId===bounced.checkId).amountCents,'30000');
  }finally{await office.close();}
  console.log('P7JL signed-in Chromium opened a stopped check, a separate $300 bank return after full reported release and an unmatched draw release, then verified that linking $60 from the $100 release left the controller exactly $40 to reconcile.');
}
