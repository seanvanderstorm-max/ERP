import assert from 'node:assert/strict';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {chicagoToday} from './depreciation-filing-fixture.mjs';
import {sampleSignedFile} from './sample-signed-file.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export const wipClauses=[
  {group:'Work clauses',code:'ROOF',locator:'Page 1, section 2a',words:'Remove existing roof and install a replacement roofing system.'},
  {group:'Customer acceptance clauses',code:'ACCEPT',locator:'Page 1, section 3',words:'Customer signs the completion certificate after inspection.'},
  {group:'Price clauses',code:'PRICE',locator:'Page 1, section 4',words:'The fixed contract price is $100,000.00.'}
];
export const factsPanel=page=>page.getByRole('region',{name:'Contract facts',exact:true});
export async function verifiedWipBase(page,fixture,{signedDate=chicagoToday()}={}){
  const facts=factsPanel(page),base='/v1/jobs/'+fixture.job.id+'/signed-base',path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/contract-facts';
  const additionalTerms=fixture.additionalSignedTerms?'\n'+fixture.additionalSignedTerms:'';
  const copy=await sampleSignedFile(page,fixture,'signed-customer-contract',wipClauses.map(c=>c.locator+' '+c.words).join('\n')+'\nSection 2b: Install the specified flashing.'+additionalTerms+' Signed by Avery Reed.');
  await button(facts,'Open contract facts').click();
  const panel=facts.getByRole('region',{name:'Signed contract for this job',exact:true});
  await button(panel,'Record signed job contract').click();
  for(const [k,v] of [['Contract reference','SIGNED-TX-101'],['Converted job reference','CONVERTED-TX-101'],['Customer signer','Avery Reed'],
    ['Contract signing date',signedDate],['Original contract amount','100000.00']])await panel.getByLabel(k,{exact:true}).fill(v);
  await panel.getByRole('combobox',{name:'Signed evidence source',exact:true}).selectOption('job_document');
  await panel.getByRole('combobox',{name:'Signed job document',exact:true}).selectOption(copy.document.id);
  await panel.getByRole('combobox',{name:'Signed document version',exact:true}).selectOption(copy.version.id);
  const {event:observed}=await savedCommand(page,base,()=>button(panel,'Save signed job contract').click());
  let accepted;
  await withClaimReviewer(page,fixture,async reviewer=>{
    const root=factsPanel(reviewer);await button(root,'Open contract facts').click();
    const review=root.getByRole('region',{name:'Signed contract for this job',exact:true});
    await review.getByLabel('Base review note',{exact:true}).fill('Compared the signer, agreed price and work to the original signed PDF.');
    accepted=(await savedCommand(reviewer,base,()=>button(review,'Verify signed job contract').click())).event;
  },'independent-wip-contract-reviewer',navigateToCollectionJob);
  assert.notEqual(observed.actor,accepted.actor);assert.equal(accepted.evidence.sha256,copy.version.sha256);
  await button(facts,'Refresh contract facts').click();return {facts,base,path,copy,accepted,observed};
}
export async function prepareWipFacts(page,fixture,{twoWork=false,signedDate}={}){
  const state=await verifiedWipBase(page,fixture,{signedDate});
  for(const c of wipClauses){
    const zone=state.facts.getByRole('group',{name:c.group,exact:true});
    await zone.getByLabel('Clause code 1',{exact:true}).fill(c.code);
    await zone.getByLabel('Clause location 1',{exact:true}).fill(c.locator);
    await zone.getByRole('textbox',{name:'Clause wording 1',exact:true}).fill(c.words);
    if(c.code==='ROOF'&&twoWork){
      await button(zone,'Add clause').click();
      await zone.getByLabel('Clause code 2',{exact:true}).fill('FLASH');
      await zone.getByLabel('Clause location 2',{exact:true}).fill('Page 1, section 2b');
      await zone.getByRole('textbox',{name:'Clause wording 2',exact:true}).fill('Install the specified flashing.');
    }
  }
  const {event}=await savedCommand(page,state.path,()=>button(state.facts,'Save contract facts').click());
  return {...state,event};
}
