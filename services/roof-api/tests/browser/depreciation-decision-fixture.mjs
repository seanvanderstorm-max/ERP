import {chicagoToday} from './depreciation-filing-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function recordDepreciationDecision(page,file,{ref,approved,approval='',denied,denial=''}){
  const panel=file.area.getByRole('region',{name:'Carrier depreciation decisions',exact:true});
  await panel.getByRole('combobox',{name:'Filing for carrier decision',exact:true}).selectOption(file.filing.data.filingId);
  await panel.getByLabel('Carrier decision date',{exact:true}).fill(chicagoToday());
  await panel.getByLabel('Carrier decision reference',{exact:true}).fill(ref);
  await panel.getByLabel('Approved amount',{exact:true}).fill(approved);
  if(approval)await panel.getByRole('textbox',{name:'Approval reason',exact:true}).fill(approval);
  await panel.getByLabel('Denied amount',{exact:true}).fill(denied);
  if(denial)await panel.getByRole('textbox',{name:'Denial reason',exact:true}).fill(denial);
  await panel.getByRole('combobox',{name:'Carrier decision evidence source',exact:true}).selectOption('external_reference');
  await panel.getByLabel('External evidence reference',{exact:true}).fill('Carrier decision letter '+ref);
  const {event}=await savedCommand(page,file.base,()=>button(panel,'Record carrier decision').click());
  return {panel,event,article:panel.getByRole('article',{name:'Carrier decision '+ref,exact:true})};
}
