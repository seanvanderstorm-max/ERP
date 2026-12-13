import assert from 'node:assert/strict';
import {enterCarrierStatement,openDepreciationFrom} from './depreciation-file-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyFilingDeadline(page,fixture){
  const statement=await enterCarrierStatement(page,fixture,{cap:'875.25',reference:'DPR-CARRIER-101'});
  const {area,base}=await openDepreciationFrom(page,fixture,statement);
  const panel=area.getByRole('region',{name:'Carrier filing deadline',exact:true});
  const observed=fixture.claim.data.lossDate,deadlineAfter=days=>{
    const date=new Date(observed+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);
  };
  const firstDate=deadlineAfter(21),extendedDate=deadlineAfter(45);
  const fillSource=async(ref,reason)=>{
    await panel.getByLabel('Carrier notice date',{exact:true}).fill(observed);
    await panel.getByLabel('Carrier issuer or desk',{exact:true}).fill('Synthetic recoverables desk');
    await panel.getByLabel('Deadline source reference',{exact:true}).fill(ref);
    if(reason)await panel.getByLabel('Deadline change reason',{exact:true}).fill(reason);
  };
  await panel.getByText('Filing deadline unknown',{exact:true}).waitFor();
  await panel.getByLabel('Carrier deadline date',{exact:true}).fill(firstDate);
  await fillSource('CARRIER-NOTICE-A');
  const {event:first}=await savedCommand(page,base,()=>button(panel,'Record carrier deadline').click());
  await button(panel,'Replace carrier deadline').click();
  await panel.getByLabel('Carrier deadline date',{exact:true}).fill(extendedDate);
  await fillSource('CARRIER-NOTICE-B','The assigned adjuster extended the filing period.');
  const {event:second}=await savedCommand(page,base,()=>button(panel,'Save revised deadline').click());
  assert.equal(second.data.deadlineDate,extendedDate);assert.equal(second.data.previous.sha256,first.sha256);
  await button(panel,'Withdraw carrier deadline').click();
  await fillSource('CARRIER-NOTICE-C','Desk withdrew the date pending carrier review.');
  const {event:third}=await savedCommand(page,base,()=>button(panel,'Confirm deadline withdrawal').click());
  assert.equal(third.data.previous.sha256,second.sha256);
  const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===base),
    button(area,'Refresh depreciation collection file').click()]);
  const view=await response.json();
  assert.equal(view.filingDeadline.current,null);
  assert.equal(view.file.recoverableMaximumCents,'87525');
  assert.equal(view.file.statement.sha256,statement.sha256);
  await panel.getByText('Filing deadline unknown',{exact:true}).waitFor();
  await panel.locator('summary').filter({hasText:'Filing deadline history'}).click();
  const text=await panel.innerText();
  for(const value of ['CARRIER-NOTICE-A','CARRIER-NOTICE-B','CARRIER-NOTICE-C',firstDate,extendedDate,'Desk withdrew the date pending carrier review.'])assert.ok(text.includes(value),value);
  console.log('P7IT signed-in Chromium recorded, extended and withdrew a carrier-supplied filing deadline, then reopened the file to verify the unknown current date, all three notices and the original recoverable amount.');
}
