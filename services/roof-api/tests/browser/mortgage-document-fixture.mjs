import assert from 'node:assert/strict';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export const checklistPanel=s=>s.area.getByRole('region',{name:'Lender document checklist',exact:true});
export const documentCard=(s,name)=>checklistPanel(s).getByRole('article',{name:'Lender document '+name,exact:true});
export async function addLenderDocument(page,s,input){
  const panel=checklistPanel(s);
  for(const [label,value] of Object.entries({'Document requested':input.name,'Responsible person or desk':input.owner,
    'Lender request date':input.requested??'','Document due date':input.due??'','Lender request source':input.source})){
    await panel.getByLabel(label,{exact:true}).fill(value);
  }
  const {event}=await savedCommand(page,s.base,()=>button(panel,'Add lender document request').click());
  assert.equal(event.data.itemId,event.id);
  const article=documentCard(s,input.name);await article.waitFor();
  return {...input,id:event.id,event,article};
}
export async function completeLenderDocument(page,s,item,date,evidence){
  const a=documentCard(s,item.name);await button(a,'Complete document request').click();
  await a.getByLabel('Document received date',{exact:true}).fill(date);
  const select=a.getByRole('combobox',{name:'Lender document evidence source',exact:true});
  if(evidence.version){
    await select.selectOption('job_document');
    await a.getByRole('combobox',{name:'Lender job document',exact:true}).selectOption(evidence.document.id);
    await a.getByRole('combobox',{name:'Lender document version',exact:true}).selectOption(evidence.version.id);
  }else{
    await select.selectOption('external_reference');await a.getByLabel('External evidence reference',{exact:true}).fill(evidence.reference);
  }
  const {event}=await savedCommand(page,s.base,()=>button(a,'Save document completion').click());
  assert.equal(event.data.itemId,item.id);return event;
}
