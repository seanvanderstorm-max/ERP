import assert from 'node:assert/strict';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {chicagoToday} from './depreciation-filing-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export const disputePanel=page=>page.getByRole('region',{name:'Collection disputes',exact:true});
export async function navigateToCollectionJob(page){
  await button(page.getByRole('navigation',{name:'Main navigation',exact:true}),'Jobs').click();
  const job=page.getByRole('article').filter({has:page.getByText('Manual estimate job',{exact:true})});
  await button(job,'Open job').click();
}
export async function openInvoiceSource(page,fixture,panel,sourceId,invoiceRef){
  const path='/v1/jobs/'+fixture.job.id+'/collection-disputes/invoices/'+sourceId;
  const [res]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),
    button(panel,'Open invoice '+invoiceRef).click()]);
  assert.equal(res.status(),200,await res.text());return (await res.json()).item;
}
export async function verifiedDisputeInvoice(page,fixture,{invoiceDate=chicagoToday(),balanceDate=chicagoToday()}={}){
  const panel=disputePanel(page),base='/v1/jobs/'+fixture.job.id+'/collection-disputes',invoiceRef='INV-TX-410';
  await button(panel,'Open collection disputes').click();
  const invoices=panel.getByRole('region',{name:'Invoice sources for disputes',exact:true});
  await button(invoices,'Record invoice balance').click();
  await invoices.getByRole('combobox',{name:'Invoice source type',exact:true}).selectOption('external');
  for(const [key,value] of Object.entries({'Source system':'QuickBooks','Accounting account':'Tarrant fixture books','Invoice reference':invoiceRef,
    'Invoice date':invoiceDate,'Invoice amount':'650.00','Balance as of':balanceDate,'Invoice balance source':'AR aging worksheet TX-410'})){
    await invoices.getByLabel(key,{exact:true}).fill(value);
  }
  const portions=[['carrier','Synthetic carrier','400.00','400.00'],['homeowner','Avery Customer','250.00','200.00']];
  for(const [i,[role,name,assigned,outstanding]] of portions.entries()){
    if(i)await button(invoices,'Add payer portion').click();
    const n=i+1;
    await invoices.getByRole('combobox',{name:'Payer role '+n,exact:true}).selectOption(role);
    await invoices.getByLabel('Payer name '+n,{exact:true}).fill(name);
    await invoices.getByLabel('Assigned amount '+n,{exact:true}).fill(assigned);
    await invoices.getByLabel('Outstanding amount '+n,{exact:true}).fill(outstanding);
  }
  await invoices.getByLabel('External evidence reference',{exact:true}).fill('Office invoice and AR aging report TX-410');
  const {event:record}=await savedCommand(page,base+'/invoices',()=>button(invoices,'Save invoice balance').click());
  const sourceId=record.sourceId??record.id;
  let verified;
  await withClaimReviewer(page,fixture,async reviewer=>{
    const area=disputePanel(reviewer);await button(area,'Open collection disputes').click();
    await openInvoiceSource(reviewer,fixture,area,sourceId,invoiceRef);
    await area.getByLabel('Invoice source review reason',{exact:true}).fill('Checked issued invoice and each payer outstanding balance.');
    const {event}=await savedCommand(reviewer,base+'/invoices/'+sourceId,()=>button(area,'Verify invoice balance').click());
    verified=event;
  },'independent-invoice-balance-reviewer',navigateToCollectionJob);
  const item=await openInvoiceSource(page,fixture,panel,sourceId,invoiceRef);
  return {base,panel,invoices,invoiceRef,sourceId,item,verified,record};
}
export async function openPayerDispute(page,fixture,{amount='175.00',payerIndex=0}={}){
  const file=await verifiedDisputeInvoice(page,fixture);
  await file.panel.getByRole('combobox',{name:'Disputed payer portion',exact:true}).selectOption(String(payerIndex));
  await file.panel.getByLabel('Disputed amount',{exact:true}).fill(amount);
  await file.panel.getByLabel('Dispute date',{exact:true}).fill(chicagoToday());
  await file.panel.getByLabel('Dispute reason',{exact:true}).fill('Payer requested documentation for disputed roofing scope.');
  await file.panel.getByLabel('External evidence reference',{exact:true}).fill('Collections call report DIS-1');
  const {event}=await savedCommand(page,file.base,()=>button(file.panel,'Open payer dispute').click());
  return {...file,dispute:event};
}
