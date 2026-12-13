import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function saveRollforward(page,position,reason){
  const area=position.area.getByRole('region',{name:'Period rollforward',exact:true}),path=position.path+'/rollforward';
  const opener=button(area,'Open period rollforward').or(button(area,'Refresh period rollforward'));
  const report=await readOnClick(page,path,opener);
  await area.getByRole('textbox',{name:'Rollforward reason',exact:true}).fill(reason);
  const {event}=await savedCommand(page,path,()=>button(area,'Save period rollforward').click());
  return {area,path,report,event};
}
