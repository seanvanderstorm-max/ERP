import assert from 'node:assert/strict';
import {chicagoToday} from './depreciation-filing-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export const accountingApplications=page=>page.getByRole('region',{name:'Accounting receipt applications',exact:true});
export async function verifiedExternalApplication(page,fixture,{ref='QB-APP-47',invoice='QB-INV-450',invoiceFace='650.25',account='Synthetic Texas books',amount='90.00',face='175.00',payerRole='carrier',payerName='Synthetic carrier',invoiceDate=chicagoToday(),applicationDate=chicagoToday()}={}){
  const area=accountingApplications(page),owner=fixture.claim?'claims/'+fixture.claim.id:'jobs/'+fixture.job.id;
  const base='/v1/'+owner+'/collection-applications/external';
  if(await button(area,'Open accounting receipt applications').count())await button(area,'Open accounting receipt applications').click();
  await button(area,'Record external accounting application').click();
  const date=chicagoToday();
  for(const [label,value] of Object.entries({'Accounting source system':'QuickBooks','Accounting company reference':account,'Invoice reference':invoice,
    'Invoice date':invoiceDate,'Invoice face amount':invoiceFace,'Receipt reference':'RCPT-'+ref,'Receipt trace':'TRACE-'+ref,'Receipt date':date,
    'Receipt face amount':face,'Payment source name':payerName,'Application reference':ref,'Application date':applicationDate,'Applied amount':amount})){
    await area.getByLabel(label,{exact:true}).fill(value);
  }
  await area.getByRole('combobox',{name:'Payment source role',exact:true}).selectOption(payerRole);
  await area.getByRole('combobox',{name:'Accounting application evidence source',exact:true}).selectOption('external_reference');
  await area.getByLabel('External evidence reference',{exact:true}).fill('Accounting application detail '+ref);
  const [stored]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===base),
    button(area,'Save external application').click()]);
  assert.equal(stored.status(),201,await stored.text());
  const card=area.getByRole('article',{name:'External application '+ref,exact:true});
  await card.waitFor();assert.equal(await button(card,'Verify external application').count(),0);
  let approved;
  await withClaimReviewer(page,fixture,async reviewer=>{
    const panel=accountingApplications(reviewer);
    await button(panel,'Open accounting receipt applications').click();
    const record=panel.getByRole('article',{name:'External application '+ref,exact:true});
    await record.getByLabel('Application review reason',{exact:true}).fill('Checked exact receipt, invoice and applied cents against named accounting records.');
    const [r]=await Promise.all([reviewer.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.startsWith(base+'/')),
      button(record,'Verify external application').click()]);
    assert.equal(r.status(),201,await r.text());approved={id:new URL(r.url()).pathname.split('/').at(-1),event:(await r.json()).event};
  },'accounting-review-'+ref,fixture.claim?undefined:navigateToCollectionJob);
  return {...approved,ref};
}
