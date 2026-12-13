import assert from 'node:assert/strict';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export const drawPanel=s=>s.area.getByRole('region',{name:'Lender draw terms',exact:true});
export async function addDraw(page,state,input){
  const area=drawPanel(state);
  for(const [label,value] of Object.entries({'Draw reference':input.reference,'Lender name on draw terms':input.lender,
    'Lender draw conditions':input.conditions,'Draw maximum (USD)':input.amount,'Lender terms date':input.date??'','Draw terms source':input.source})){
    await area.getByLabel(label,{exact:true}).fill(value);
  }
  const {event}=await savedCommand(page,state.base,()=>button(area,'Save lender draw terms').click());
  assert.equal(event.data.drawId,event.id);
  const article=area.getByRole('article',{name:'Lender draw '+input.reference,exact:true});
  await article.waitFor();return {...input,id:event.id,event,article};
}
