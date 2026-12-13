import assert from 'node:assert/strict';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function scheduleInspection(page,state,draw,input){
  const area=draw.article.getByRole('region',{name:'Inspection appointments for '+draw.reference,exact:true});
  const fields={'Inspection reference':input.reference,'Inspection date':input.date,'Inspection local time':input.time??'',
    'Inspection UTC offset':input.offset??'','Inspector or desk':input.inspector,'Inspection location':input.location??'',
    'Inspection source reference':input.source};
  for(const [label,value] of Object.entries(fields))await area.getByLabel(label,{exact:true}).fill(value);
  const {event}=await savedCommand(page,state.base,()=>button(area,'Schedule lender inspection').click());
  assert.equal(event.data.inspectionId,event.id);
  const article=area.getByRole('article',{name:'Lender inspection '+input.reference,exact:true});
  await article.waitFor();
  return {...input,id:event.id,event,article};
}
