import assert from 'node:assert/strict';
import {createMortgageCase,newHeldCheck,releaseHeldCheck,readMortgageCase} from './mortgage-case-fixture.mjs';
import {addDraw} from './mortgage-draw-fixture.mjs';
import {fileAcceptedPacket,chicagoToday} from './depreciation-filing-fixture.mjs';
import {recordDepreciationDecision} from './depreciation-decision-fixture.mjs';
import {verifiedExternalApplication} from './collection-application-fixture.mjs';
import {navigateToCollectionJob,verifiedDisputeInvoice} from './collection-dispute-fixture.mjs';
import {afterToday,recordPromise} from './collection-promise-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyDatedCollectionsHandoff(page,fixture){
  const mortgage=await createMortgageCase(page,fixture,{partiallyReleased:true});
  await button(mortgage.checks,'Back to check register').click();
  const closed=await newHeldCheck(page,fixture,mortgage.checks,{reference:'CLOSED-CHECK-42',amount:'250.00'});
  const closedPath='/v1/claims/'+fixture.claim.id+'/held-checks/'+closed.checkId+'/mortgage-case';
  const {area}=await readMortgageCase(page,mortgage.checks,closedPath);
  await area.getByLabel('Payer on held check',{exact:true}).fill('Synthetic carrier');
  await area.getByLabel('Payer source reference',{exact:true}).fill('Carrier deposit log C-42');
  await savedCommand(page,closedPath,()=>button(area,'Save mortgage collection case').click());
  const draw=await addDraw(page,{area,base:closedPath},{reference:'FINAL-DRAW-42',lender:'Synthetic lender',conditions:'Final roof inspection',amount:'250.00',source:'Draw agreement 42',date:fixture.claim.data.lossDate});
  const release=await releaseHeldCheck(page,mortgage.checks,fixture,closed,'FINAL-RELEASE-42','250.00');
  await readMortgageCase(page,mortgage.checks,closedPath);
  const drawMatch=draw.article.getByRole('region',{name:'Draw release matches for FINAL-DRAW-42',exact:true});
  await button(drawMatch,'Browse check releases').click();await drawMatch.getByRole('combobox',{name:'Released check amount',exact:true}).selectOption(release.sha256);
  await drawMatch.getByLabel('Match amount (USD)',{exact:true}).fill('250.00');await drawMatch.getByRole('combobox',{name:'Draw match type',exact:true}).selectOption('final');
  await drawMatch.getByLabel('Draw match source',{exact:true}).fill('Lender final allocation 42');
  await savedCommand(page,closedPath,()=>button(drawMatch,'Save draw release match').click());
  const file=await fileAcceptedPacket(page,fixture);
  const decision=await recordDepreciationDecision(page,file,{ref:'CARRIER-HANDOFF-21',approved:'80.00',approval:'Carrier approved the actual roof completion.',denied:'0.00'});
  const app=await verifiedExternalApplication(page,fixture,{ref:'HANDOFF-APP-62',invoice:'INV-TX-410',invoiceFace:'650.00',account:'Tarrant fixture books'});
  const dep=file.area.getByRole('region',{name:'Depreciation receipt matches',exact:true});
  await dep.getByRole('combobox',{name:'Carrier approval to match',exact:true}).selectOption(decision.event.id);
  await button(dep,'Browse receipt applications').click();await dep.getByRole('combobox',{name:'Receipt application to match',exact:true}).selectOption(app.id);
  await dep.getByLabel('Receipt match amount',{exact:true}).fill('20.00');await dep.getByLabel('Receipt match source',{exact:true}).fill('Controller allocation A');
  await savedCommand(page,file.base,()=>button(dep,'Save depreciation receipt match').click());
  await navigateToCollectionJob(page);
  const invoice=await verifiedDisputeInvoice(page,fixture);
  const p=await recordPromise(page,fixture,invoice.panel,{payer:'Synthetic carrier',by:'Carrier contact',amount:'45.00'});
  const fulfill=p.article.getByRole('region',{name:'Promise fulfillment',exact:true});
  await button(fulfill,'Browse promise receipt applications').click();await fulfill.getByRole('combobox',{name:'Promise receipt application',exact:true}).selectOption(app.id);
  await fulfill.getByLabel('Promise match amount',{exact:true}).fill('40.00');await fulfill.getByLabel('Promise match source',{exact:true}).fill('Controller allocation B');
  await savedCommand(page,p.base+'/'+p.id,()=>button(fulfill,'Save promise receipt match').click());
  const section=page.getByRole('region',{name:'Dated collections handoff',exact:true}),path='/v1/jobs/'+fixture.job.id+'/collections-handoff';
  async function snapshot(date){
    await section.getByLabel('Collection handoff date',{exact:true}).fill(date);
    const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),
      button(section,'Prepare dated collections handoff').click()]);
    assert.equal(r.status(),200,await r.text());return (await r.json()).report;
  }
  for(const option of ['Include claim cases','Include invoice disputes and promises','Include accounting evidence','Include private document references']){
    await section.getByRole('checkbox',{name:option,exact:true}).check();
  }
  const previous=await snapshot(afterToday(-1));assert.equal(previous.cases.length,0);
  assert.equal(previous.cash.recordedReceiptCents,'0');assert.equal(previous.observedFunds.grossHeldCents,'0');
  const current=await snapshot(chicagoToday());
  assert.equal(current.observedFunds.grossHeldCents,'140001');assert.equal(current.observedFunds.releasedCents,'35000');
  const original=current.observedFundSources.find(c=>c.checkId===closed.checkId);
  assert.equal(original.registration.sha256,closed.sha256);assert.equal(original.source.sha256,release.sha256);
  assert.equal(original.faceCents,'25000');assert.ok(JSON.stringify(original.releases).includes('FINAL-RELEASE-42'));
  assert.equal(current.cases.some(c=>c.recordId===closed.checkId),false);
  assert.equal(current.cash.recordedReceiptCents,'17500');assert.equal(current.cash.externallyAppliedToJobCents,'9000');
  assert.equal(current.cash.matchedApplicationCents,'6000');assert.equal(current.cash.receipts.length,1);
  assert.deepEqual(new Set(current.cash.matches.map(i=>i.kind)),new Set(['promise','depreciation']));
  assert.equal(current.financialEffect,'none');
  const reviewed=section.getByRole('region',{name:'Reviewed collections handoff',exact:true});
  const funds=reviewed.getByRole('region',{name:'Observed check sources',exact:true});
  const retained=funds.locator('details').filter({hasText:'CLOSED-CHECK-42'});
  await retained.locator('summary').first().click();
  const proof=await retained.innerText();
  for(const evidence of ['CLOSED-CHECK-42','FINAL-RELEASE-42','$250.00',closed.sha256,release.sha256])assert.ok(proof.includes(evidence),evidence);
  const [fileDownload]=await Promise.all([page.waitForEvent('download'),button(section,'Download reviewed collections handoff').click()]);
  const bytes=[];for await(const chunk of await fileDownload.createReadStream())bytes.push(chunk);
  assert.deepEqual(JSON.parse(Buffer.concat(bytes).toString('utf8')),current);
  for(const [label,amount] of [['Gross still held','$1400.01'],['Recorded external receipts','$175.00'],['Externally applied to this job','$90.00'],['Matched to collection cases','$60.00']]){
    const term=reviewed.locator('dt').filter({hasText:new RegExp('^'+label+'$')});
    assert.equal(await term.locator('xpath=following-sibling::dd[1]').innerText(),amount);
  }
  await section.getByRole('checkbox',{name:'Include accounting evidence',exact:true}).uncheck();
  const scoped=await snapshot(chicagoToday());assert.equal(scoped.sections.cash,false);assert.equal(scoped.cash,null);
  assert.equal(scoped.observedFunds.availableCents,'140001');assert.notEqual(scoped.sha256,current.sha256);
  console.log('P7JM signed-in Chromium verified a dated handoff before and after staff recorded evidence, separately reconciled $1,400.01 held, one $175 receipt, $90 applied and $60 matched across two collection cases, and downloaded the exact reviewed report.');
}
