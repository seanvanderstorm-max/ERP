import {enterCarrierStatement,openDepreciationFrom} from './depreciation-file-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function openEvidenceChecklist(page,fixture,cap='875.25'){
  const source=await enterCarrierStatement(page,fixture,{cap,reference:'DEPR-COMPLETION-01'});
  const file=await openDepreciationFrom(page,fixture,source);
  return {...file,checklist:file.area.getByRole('region',{name:'Depreciation completion evidence',exact:true})};
}
export async function addEvidenceRequirement(page,file,name,source,owner=''){
  const panel=file.checklist;
  await panel.getByLabel('Completion item name',{exact:true}).fill(name);
  await panel.getByLabel('Completion requirement source',{exact:true}).fill(source);
  await panel.getByLabel('Completion item owner',{exact:true}).fill(owner);
  const {event}=await savedCommand(page,file.base,()=>button(panel,'Add completion requirement').click());
  return {event,card:panel.getByRole('article',{name:'Completion item '+name,exact:true}),name};
}
export async function saveCompletionEvidence(page,fixture,file,item,{doc,reference,note}){
  const {card}=item;
  await button(card,'Record completion evidence').click();
  await card.getByLabel('Completion evidence date',{exact:true}).fill(fixture.claim.data.lossDate);
  await card.getByLabel('Completion evidence note',{exact:true}).fill(note);
  if(doc){
    await card.getByRole('combobox',{name:'Completion evidence source',exact:true}).selectOption('job_document');
    await card.getByRole('combobox',{name:'Completion document',exact:true}).selectOption(doc.document.id);
    await card.getByRole('combobox',{name:'Completion document version',exact:true}).selectOption(doc.version.id);
  }else{
    await card.getByRole('combobox',{name:'Completion evidence source',exact:true}).selectOption('external_reference');
    await card.getByLabel('External evidence reference',{exact:true}).fill(reference);
  }
  const {event}=await savedCommand(page,file.base,()=>button(card,'Save completion evidence').click());
  return event;
}
