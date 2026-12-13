import assert from 'node:assert/strict';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {makeReviewedSupplement,savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function reportEditionSubmission(page,fixture,draft){
  await withClaimReviewer(page,fixture,async reviewer=>{
    await button(reviewer,'Open supplements in Contracts').click();
    const card=reviewer.getByRole('article').filter({has:reviewer.getByText(draft.title,{exact:true})});
    await button(card,'Open supplement').click();
    const preview=reviewer.getByRole('region',{name:'Supplement package preview',exact:true});
    await button(preview,'Preview supplement package').click();
    const editions=preview.getByRole('region',{name:'Supplement package editions',exact:true});
    await button(editions,'Open saved editions').click();
    await button(editions,'Inspect edition 1').click();
    const review=editions.getByRole('region',{name:'Independent edition review',exact:true});
    await review.getByLabel('Reviewer reason').fill('Both submitted line amounts match the approved worksheet.');
    await button(review,'Approve package edition').click();
    await review.getByText('Approved for internal use · Edition 1',{exact:true}).waitFor();
  },'independent-package-reviewer');
  await button(draft.editions,'Inspect edition 1').click();
  const review=draft.editions.getByRole('region',{name:'Independent edition review',exact:true});
  await review.getByText('Approved for internal use · Edition 1',{exact:true}).waitFor();
  const submission=review.getByRole('region',{name:'Reported external submissions',exact:true});
  await button(submission,'Open submission history').click();
  await button(submission,'Record outside submission').click();
  await submission.getByLabel('Submission channel').selectOption('carrier_portal');
  await submission.getByLabel('Submission recipient').fill('Synthetic carrier desk');
  await submission.getByLabel('Submission confirmation reference').fill('PORTAL-LINE-TEST');
  await submission.getByLabel('Supporting evidence reference').fill('Synthetic portal receipt for two lines');
  const submissions=draft.base+'/package-submissions';
  const {event}=await savedCommand(page,submissions,()=>button(submission,'Save external submission record').click());
  await submission.getByText(/Carrier portal · Edition 1 · PORTAL-LINE-TEST/).click();
  const register=submission.getByRole('region',{name:'Carrier determinations',exact:true});
  await button(register,'Open determination register').click();
  return {register,path:submissions+'/'+event.id+'/determinations'};
}

export async function recordDecision(page,register,path,revision,approved){
  await button(register,revision===1?'Record carrier determination':'Replace carrier determination').click();
  await register.getByLabel('Carrier decision').selectOption('partial_approval');
  await register.getByLabel('Total approved on this determination (USD)').fill(approved);
  await register.getByLabel('Determination evidence reference').fill('Synthetic decision '+revision);
  await register.getByLabel('Determination details').fill('Partial written approval from the carrier.');
  if(revision>1)await register.getByLabel('Reason for replacement').fill('New written aggregate approved by the carrier.');
  const {event}=await savedCommand(page,path,()=>button(register,'Save carrier determination').click());
  await register.getByText('Determination revision '+revision+' recorded.',{exact:true}).waitFor();
  return event;
}

async function portions(area,code,approved,denied,unresolved){
  for(const [label,value] of Object.entries({Approved:approved,Denied:denied,Unresolved:unresolved})){
    await area.getByLabel(label+' '+code,{exact:true}).fill(value);
  }
}

export async function verifyDeterminationAllocations(page,fixture){
  const {register,path}=await reportEditionSubmission(page,fixture,await makeReviewedSupplement(page,fixture,{both:true}));
  const firstDecision=await recordDecision(page,register,path,1,'18.00');
  const allocationsPath=path+'/line-allocations';
  await button(register,'Open line allocations').click();
  const view=register.getByRole('region',{name:'Carrier determination line allocations',exact:true});
  await button(view,'Prepare line allocations').click();
  await portions(view,'RF','12.00','3.00','5.00');
  await portions(view,'FLASH','6.00','4.00','4.99');
  await view.getByLabel('Allocation evidence note').fill('Page 2 of the carrier response separates denials from items still under review.');
  const save=button(view,'Save line allocations');
  let writes=0;
  const countWrites=r=>{if(r.method()==='POST'&&new URL(r.url()).pathname===allocationsPath)writes++;};
  page.on('request',countWrites);
  await save.click();
  await view.getByRole('alert').filter({hasText:'must add up to its submitted amount'}).waitFor();
  assert.equal(writes,0,'The one-cent shortfall must never reach the save command');
  page.off('request',countWrites);
  await view.getByLabel('Unresolved FLASH',{exact:true}).fill('5.00');
  const first=await savedCommand(page,allocationsPath,()=>save.click());
  assert.equal(first.event.revision,1);
  assert.deepEqual(first.event.totals,{requestedCents:'3500',approvedCents:'1800',deniedCents:'700',unresolvedCents:'1000'});
  const rows=Object.fromEntries(first.event.lines.map(line=>[line.code,line]));
  assert.deepEqual([rows.RF.approvedCents,rows.RF.deniedCents,rows.RF.unresolvedCents],['1200','300','500']);
  assert.deepEqual([rows.FLASH.approvedCents,rows.FLASH.deniedCents,rows.FLASH.unresolvedCents],['600','400','500']);
  await button(view,'Revise line allocations').click();
  await portions(view,'FLASH','6.00','9.00','0.00');
  const correction='Later line explanation clarifies which unpaid flashing dollars were denied.';
  await view.getByLabel('Allocation evidence note').fill(correction);
  const second=await savedCommand(page,allocationsPath,()=>button(view,'Save line allocations').click());
  assert.equal(second.event.revision,2);assert.notEqual(second.event.sha256,first.event.sha256);
  assert.deepEqual(second.event.totals,{requestedCents:'3500',approvedCents:'1800',deniedCents:'1200',unresolvedCents:'500'});
  await register.getByText('Current carrier-approved total $18.00',{exact:true}).waitFor();
  await button(view,'View allocation history').click();
  const allocationsHistory=view.getByRole('region',{name:'Allocation history',exact:true});
  const original=allocationsHistory.getByRole('article',{name:'Allocation revision 1',exact:true});
  await original.getByText('Page 2 of the carrier response separates denials from items still under review.',{exact:false}).waitFor();
  const oldTotal=original.getByRole('row').filter({hasText:'Total'});
  for(const amount of ['$35.00','$18.00','$7.00','$10.00'])await oldTotal.getByText(amount,{exact:true}).waitFor();
  const revised=allocationsHistory.getByRole('article',{name:'Allocation revision 2',exact:true});
  await revised.getByText(correction,{exact:false}).waitFor();
  await revised.getByRole('row').filter({hasText:'Total'}).getByText('$12.00',{exact:true}).waitFor();
  const newer=await recordDecision(page,register,path,2,'19.00');
  assert.notEqual(newer.sha256,firstDecision.sha256);
  await button(register,'View determination history').click();
  const history=register.getByRole('region',{name:'Determination history',exact:true});
  const summary=history.getByText(/Replaced · revision 1 ·/);await summary.click();
  const previous=summary.locator('..');
  await button(previous,'Open line allocations').click();
  const historical=previous.getByRole('region',{name:'Carrier determination line allocations',exact:true});
  await historical.getByText(correction,{exact:false}).first().waitFor();
  assert.equal(await button(historical,'Revise line allocations').count(),0);
  await register.getByText('Current carrier-approved total $19.00',{exact:true}).waitFor();
  console.log('P7HU signed-in Chromium split a partial carrier decision across two submitted lines to the cent, preserved the earlier denied and unresolved portions after a correction, and reopened the exact historical allocations after the carrier replaced its decision.');
}
