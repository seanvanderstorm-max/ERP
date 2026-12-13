import {prepareWipFacts} from './wip-contract-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function assignWipScope(page,fixture,{partial=false,separateFlashing=false,signedDate}={}){
  const state=await prepareWipFacts(page,fixture,{twoWork:true,signedDate});
  const path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/obligations';
  await button(state.facts,'Open performance obligations').click();
  const area=state.facts.getByRole('region',{name:'Performance obligations',exact:true});
  await area.getByLabel('Obligation code 1',{exact:true}).fill('ROOF-SYSTEM');
  await area.getByLabel('Obligation title 1',{exact:true}).fill('Roof system installation');
  await area.getByRole('textbox',{name:'Promised work 1',exact:true}).fill('Deliver the replacement roof system described in the signed scope.');
  await area.getByRole('checkbox',{name:'Assign ROOF to obligation 1',exact:true}).check();
  if(separateFlashing){
    await button(area,'Add performance obligation').click();
    await area.getByLabel('Obligation code 2',{exact:true}).fill('FLASHING');
    await area.getByLabel('Obligation title 2',{exact:true}).fill('Flashing installation');
    await area.getByRole('textbox',{name:'Promised work 2',exact:true}).fill('Install and deliver the flashing in the signed schedule.');
    await area.getByRole('checkbox',{name:'Assign FLASH to obligation 2',exact:true}).check();
  }else if(!partial)await area.getByRole('checkbox',{name:'Assign FLASH to obligation 1',exact:true}).check();
  const {event}=await savedCommand(page,path,()=>button(area,'Save performance obligations').click());
  return {...state,obligationPath:path,obligations:area,assignment:event};
}
