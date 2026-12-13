import assert from 'node:assert/strict';
import {chicagoToday} from './depreciation-filing-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export function afterToday(days){
  const date=new Date(chicagoToday()+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);
}
export const promisePanel=page=>page.getByRole('region',{name:'Payment promises',exact:true});
export async function recordPromise(page,fixture,parent,{payer='Avery Customer',by='Avery Customer',amount='75.00',kind='conversation',
  reference='Collections call 17',due=afterToday(5),date=chicagoToday(),linked=false}={}){
  const base='/v1/jobs/'+fixture.job.id+'/collection-promises';
  const entry=parent.getByRole('article',{name:(linked?'Payer dispute ':'Invoice payer ')+payer,exact:true});
  await button(entry,'Record payment promise').click();
  const panel=promisePanel(page);
  const disputeId=await panel.getByRole('combobox',{name:'Related dispute',exact:true}).inputValue();
  assert.equal(Boolean(disputeId),linked);
  for(const [label,value] of [['Promised by',by],['Promise amount',amount],['Promise date',date],['Expected payment date',due],['Promise source reference',reference]]){
    await panel.getByLabel(label,{exact:true}).fill(value);
  }
  await panel.getByRole('combobox',{name:'Promise source type',exact:true}).selectOption(kind);
  const {event}=await savedCommand(page,base,()=>button(panel,'Save payment promise').click());
  return {panel,base,event,id:event.promiseId??event.id,article:panel.getByRole('article',{name:'Payment promise '+by,exact:true}),by,payer,reference,disputeId};
}
