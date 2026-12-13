import {createHash} from 'node:crypto';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {chicagoToday} from './depreciation-filing-fixture.mjs';
import {factsPanel} from './wip-contract-fixture.mjs';
import {sampleSignedFile} from './sample-signed-file.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function recordSignedJobChange(page,fixture,{ref,amount,description,signedDate=chicagoToday(),effectiveDate=signedDate,privateDocument=false,prior=null,revisionReason=''}){
  const facts=factsPanel(page),area=facts.getByRole('region',{name:'Signed job changes',exact:true}),path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/signed-changes';
  const signedText=[ref,'Avery Reed',amount,description,signedDate,effectiveDate].join('\n');
  const copy=privateDocument?await sampleSignedFile(page,fixture,ref,signedText):null;
  if(await button(area,'Open signed job changes').count())await button(area,'Open signed job changes').click();
  if(prior){
    await button(area,'Open signed change '+prior.ref).click();
    const detail=area.getByRole('region',{name:'Opened signed change '+prior.ref,exact:true});
    await detail.getByRole('region',{name:'Signed change edition '+(prior.event.revision+1),exact:true}).waitFor();
    await button(detail,'Revise signed job change').click();
    await area.getByLabel('Change revision reason',{exact:true}).fill(revisionReason);
  }else await button(area,'Record signed job change').click();
  for(const [key,value] of [['Change reference',ref],['Customer signer','Avery Reed'],['Signed change date',signedDate],['Change effective date',effectiveDate],
    ['Authorized change amount',amount]])await area.getByLabel(key,{exact:true}).fill(value);
  await area.getByRole('textbox',{name:'Signed change description',exact:true}).fill(description);
  if(copy){
    await area.getByRole('combobox',{name:'Signed change evidence source',exact:true}).selectOption('job_document');
    await area.getByRole('combobox',{name:'Signed job document',exact:true}).selectOption(copy.document.id);
    await area.getByRole('combobox',{name:'Signed document version',exact:true}).selectOption(copy.version.id);
  }else{
    await area.getByLabel('External evidence reference',{exact:true}).fill('Signed job change '+ref);
    await area.getByLabel('Evidence SHA-256',{exact:true}).fill(createHash('sha256').update(signedText).digest('hex'));
  }
  const target=prior?path+'/'+prior.event.changeId:path;
  const {event}=await savedCommand(page,target,()=>button(area,'Save signed job change').click());
  return {area,path,event,ref,amount,description,copy};
}
export async function verifySignedJobChange(page,fixture,c){
  let verified;
  await withClaimReviewer(page,fixture,async reviewer=>{
    const facts=factsPanel(reviewer);await button(facts,'Open contract facts').click();
    const area=facts.getByRole('region',{name:'Signed job changes',exact:true});await button(area,'Open signed job changes').click();
    await button(area,'Open signed change '+c.ref).click();
    await area.getByLabel('Change review reason',{exact:true}).fill('Independently checked the signed change amount, date and original source.');
    verified=(await savedCommand(reviewer,c.path+'/'+(c.event.changeId??c.event.id),()=>button(area,'Verify signed job change').click())).event;
  },'signed-change-verifier-'+c.ref+'-'+c.event.revision,navigateToCollectionJob);
  return verified;
}
