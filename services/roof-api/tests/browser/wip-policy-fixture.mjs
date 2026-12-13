import {afterToday} from './collection-promise-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function navigateWipPolicies(page){
  await button(page.getByRole('navigation',{name:'Main navigation',exact:true}),'Jobs').click();
  await button(page,'WIP recognition policies').click();
  const panel=page.getByRole('region',{name:'WIP recognition policies',exact:true});
  await button(panel,'Find WIP policies').click();return panel;
}
export async function prepareWipPolicy(page,fixture,{name='Roof system progress policy',method='cost_to_cost',effective=afterToday(-2),review=afterToday(45),extraRules=[]}={}){
  const panel=await navigateWipPolicies(page),base='/v1/branches/'+fixture.ctx.branchIds[0]+'/wip-policies';
  await button(panel,'New WIP policy').click();
  for(const [key,value] of [['Policy name',name],['Policy effective date',effective],['Review through date',review],['Policy source reference','Controller memorandum WIP-4']])await panel.getByLabel(key,{exact:true}).fill(value);
  await panel.getByRole('combobox',{name:'Recognition method',exact:true}).selectOption(method);
  const rules=[['CREW','labor','eligible','Include direct installed roofing crew labor.'],['OFFICE','overhead','excluded','Exclude office administration from the progress measure.'],...extraRules];
  for(const [i,[code,category,treatment,wording]] of rules.entries()){
    if(i)await button(panel,'Add cost rule').click();
    const n=i+1;await panel.getByLabel('Rule code '+n,{exact:true}).fill(code);
    await panel.getByRole('combobox',{name:'Cost category '+n,exact:true}).selectOption(category);
    await panel.getByRole('combobox',{name:'Cost treatment '+n,exact:true}).selectOption(treatment);
    await panel.getByRole('textbox',{name:'Rule wording '+n,exact:true}).fill(wording);
  }
  const {event}=await savedCommand(page,base,()=>button(panel,'Save policy edition').click());
  return {panel,base,path:base+'/'+(event.policyId??event.id),event,name,effective,review};
}
