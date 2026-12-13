import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {createWipAssignment} from './wip-assignment-fixture.mjs';
import {locateStaffCutoff} from './wip-measurement-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function externalProof(form,reference){
  const sha256=createHash('sha256').update(reference).digest('hex');
  await form.getByLabel('External evidence reference',{exact:true}).fill(reference);
  await form.getByLabel('Evidence SHA-256',{exact:true}).fill(sha256);
  return sha256;
}

export async function recordBillingLine(page,billing,{kind,ref,gross,hold='0.00',date=billing.cutoff,original=null}){
  const {area,sourcePath}=billing;
  await button(area,'Record billing line').click();
  const save=button(area,'Save billing line'),form=save.locator('xpath=ancestor::form[1]');
  const line='1',key='Texas ledger '+ref,description='Original '+kind+' details for roofing labor, '+ref+'.';
  await form.getByLabel('Billing line type',{exact:true}).selectOption(kind);
  for(const [label,value] of [['Billing source system','Billing ledger'],['Billing account reference','Texas operating company'],
    ['Billing document key',key],['Billing document reference',ref],['Billing line reference',line],['Billing date',date],
    ['Gross billed amount',gross],['Retainage included',hold],['Billing tax','0.00'],['Billing description',description]])
    await form.getByLabel(label,{exact:true}).fill(value);
  if(original){
    await button(form,'Select original billing source').click();
    await button(form,'Use original billing source '+original.ref+' · '+original.line).click();
  }
  const proof=await externalProof(form,'Issued '+kind+' '+ref+' line '+line+' gross '+gross+' including retainage '+hold);
  const {event}=await savedCommand(page,sourcePath,()=>save.click());
  await save.waitFor({state:'detached'});
  return {ref,line,event,proof};
}

export async function reviewBillingLines(page,fixture,billing,lines,subject){
  const reviews=[];
  await withClaimReviewer(page,fixture,async staff=>{
    const panel=await locateStaffCutoff(staff,billing.cutoff);
    const area=panel.getByRole('region',{name:'Billing reconciliation',exact:true});
    await button(area,'Open billing reconciliation').click();await button(area,'Open billing source register').click();
    for(const original of lines){
      await button(area,'Open billing source '+original.ref+' · '+original.line).click();
      await area.getByLabel('Billing review reason',{exact:true}).fill('Checked original '+original.ref+', billed date, retained portion and gross amount.');
      const verify=button(area,'Verify billing line');
      const {event}=await savedCommand(staff,billing.sourcePath+'/'+original.event.sourceId,()=>verify.click());
      await verify.waitFor({state:'detached'});assert.notEqual(event.actor,original.event.actor);reviews.push(event);
    }
  },subject,navigateToCollectionJob);
  return reviews;
}

export async function makeReconciledBilling(page,fixture,{setup=null}={}){
  setup??=await createWipAssignment(page,fixture);
  const cutoff=setup.assignment.cutoff,base='/v1/jobs/'+fixture.job.id+'/wip-workpaper';
  const path=base+'/billings/'+cutoff,sourcePath=base+'/billing-sources';
  const area=setup.panel.getByRole('region',{name:'Billing reconciliation',exact:true}),billing={setup,cutoff,path,sourcePath,area};
  await button(area,'Open billing reconciliation').click();await button(area,'Open billing source register').click();
  const invoice=await recordBillingLine(page,billing,{kind:'invoice',ref:'INV-380',gross:'38000.00',hold:'3800.00'});
  const credit=await recordBillingLine(page,billing,{kind:'credit',ref:'CR-20',gross:'-2000.00',hold:'-200.00'});
  const [invoiceReview,creditReview]=await reviewBillingLines(page,fixture,billing,[invoice,credit],'billing-source-controller');
  const reversal=await recordBillingLine(page,billing,{kind:'reversal',ref:'REV-10',gross:'-1000.00',hold:'-100.00',original:invoice});
  const [reversalReview]=await reviewBillingLines(page,fixture,billing,[reversal],'billing-reversal-controller');
  const {preview}=await readOnClick(page,path,button(area,'Refresh billing reconciliation'));
  const save=button(area,'Save billing reconciliation'),form=save.locator('xpath=ancestor::form[1]');
  await form.getByLabel('Billing cutoff reference',{exact:true}).fill('Reviewed billing ledger close '+cutoff);
  await externalProof(form,'Cutoff ledger INV-380 less CR-20 and REV-10, including separate retainage columns.');
  const {event}=await savedCommand(page,path,()=>save.click());
  return {...billing,preview,event,invoice,credit,reversal,invoiceReview,creditReview,reversalReview};
}
