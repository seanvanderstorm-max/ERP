import {afterToday} from './collection-promise-fixture.mjs';
import {createWipAssignment} from './wip-assignment-fixture.mjs';
import {recordCostSource,verifyCostSources,selectCostInventory} from './wip-cost-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';

export async function assembleCostInventory(page,fixture,costs,{setup=null,cutoff=afterToday(0)}={}){
  setup??=await createWipAssignment(page,fixture,{cutoff});
  const items=[];
  for(const cost of costs)
    items.push(await recordCostSource(page,fixture,{serviceDate:afterToday(-2),accountingDate:cutoff,...cost}));
  const verified=await verifyCostSources(page,fixture,items);
  const inv=await selectCostInventory(page,fixture,setup,items);
  await inv.area.getByRole('region',{name:'Saved cost inventory edition '+inv.event.revision,exact:true}).waitFor();
  return {setup,items,verified,inv};
}
export async function saveWholeCostClassification(page,fixture,state,decisions){
  const area=state.setup.panel.getByRole('region',{name:'Cost classification',exact:true});
  const path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/cost-classifications/'+state.setup.assignment.cutoff;
  await button(area,'Open cost classification').click();
  for(const [i,{rule,disposition,reason}] of decisions.entries()){
    const source=state.items[i],name=source.ref+' · '+source.line;
    if(rule)await area.getByRole('combobox',{name:'Policy rule '+name,exact:true}).selectOption(rule);
    await area.getByRole('combobox',{name:'Classification '+name,exact:true}).selectOption(disposition);
    await area.getByRole('textbox',{name:'Classification reason '+name,exact:true}).fill(reason);
  }
  const {event}=await savedCommand(page,path,()=>button(area,'Save cost classification').click());
  return {area,path,event};
}
