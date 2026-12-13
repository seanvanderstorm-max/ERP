import {makeReviewedControl} from './wip-control-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function loadReconcilingItems(page,area,path,cutoff,status='open'){
  await area.getByLabel('Reconciling items cutoff',{exact:true}).fill(cutoff);
  await area.getByRole('combobox',{name:'Reconciling item status',exact:true}).selectOption(status);
  return readOnClick(page,path,button(area,'Load reconciling items'));
}

export async function makeOpenReconcilingItem(page,fixture,{control=null,cutoff,owner='Texas AR desk',dueDate}={}){
  control??=await makeReviewedControl(page,fixture,{cutoff});
  const date=control.day,due=dueDate??date,reason='The signed QuickBooks control differs from the accepted job position by $15.37.';
  const request='Find the $15.37 discrepancy in the journal and provide a dated detail report.';
  const area=control.area.getByRole('region',{name:'Reconciling items',exact:true}),path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/reconciling-items';
  await button(area,'Open reconciling items').click();
  for(const [label,value] of [['Item owner',owner],['Item opening date',date],['Item due date',due]])
    await area.getByLabel(label,{exact:true}).fill(value);
  await area.getByRole('textbox',{name:'Requested evidence',exact:true}).fill(request);
  await area.getByRole('textbox',{name:'Item opening reason',exact:true}).fill(reason);
  const {event}=await savedCommand(page,path,()=>button(area,'Open item for control difference').click());
  return {control,area,path,event,owner,date,due,request};
}
