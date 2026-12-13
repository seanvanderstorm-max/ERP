import assert from 'node:assert/strict';
import {navigateToCollectionJob,openPayerDispute} from './collection-dispute-fixture.mjs';
import {chicagoToday} from './depreciation-filing-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyDisputeOwner(page,fixture){
  const f=await openPayerDispute(page,fixture);
  const id=f.dispute.disputeId??f.dispute.id,path=f.base+'/'+id;
  const article=f.panel.getByRole('article',{name:'Payer dispute Synthetic carrier',exact:true});
  const panel=article.getByRole('region',{name:'Dispute follow-up',exact:true});
  const today=chicagoToday(),due=new Date(today+'T12:00:00Z');due.setUTCDate(due.getUTCDate()+4);
  const later=due.toISOString().slice(0,10);
  async function fill(owner,evidence,next,date){
    for(const [label,value] of [['Collection owner',owner],['Evidence requested',evidence],['Next collection action',next],['Follow-up due date',date]]){
      const control=label==='Follow-up due date'?panel.getByLabel(label,{exact:true}):panel.getByRole('textbox',{name:label,exact:true});
      await control.fill(value);
    }
  }
  await button(panel,'Assign dispute follow-up').click();
  await fill('Collections desk','Roof completion photographs','Call the site supervisor for the photos.',today);
  const {event:first}=await savedCommand(page,path,()=>button(panel,'Save dispute follow-up').click());
  await button(panel,'Revise dispute follow-up').click();
  assert.equal(await panel.getByLabel('Collection owner',{exact:true}).inputValue(),'Collections desk');
  await fill('Field supervisor','Dated closeout photographs','Send a signed set to the collections desk.',later);
  await panel.getByLabel('Follow-up revision reason',{exact:true}).fill('Supervisor now has the original file.');
  const {event:second}=await savedCommand(page,path,()=>button(panel,'Save dispute follow-up').click());
  assert.equal(second.data.prior.sha256,first.sha256);
  await page.reload();await navigateToCollectionJob(page);await button(f.panel,'Open collection disputes').click();
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),
    button(f.panel,'Open dispute Synthetic carrier').click()]);
  const {dispute}=await r.json();assert.equal(dispute.amountCents,'17500');
  assert.equal(dispute.invoice.review.sha256,f.verified.sha256);assert.equal(dispute.followups.current.ownerName,'Field supervisor');
  assert.equal(dispute.followups.current.dueDate,later);
  const current=panel.getByRole('region',{name:'Current follow-up',exact:true});
  await current.getByText(/Dated closeout photographs/).waitFor();
  await current.getByText(/Send a signed set to the collections desk/).waitFor();
  const history=panel.locator('details').filter({hasText:'Follow-up assignment history'});
  await history.locator('summary').click();const text=await history.innerText();
  for(const value of ['Collections desk',today,'Field supervisor',later,'Supervisor now has the original file.'])assert.ok(text.includes(value),value);
  console.log('P7JE signed-in Chromium reassigned a $175 dispute, preserved its original owner and due date and verified the new owner’s dated action and requested evidence after reopening the uninsured job.');
}
