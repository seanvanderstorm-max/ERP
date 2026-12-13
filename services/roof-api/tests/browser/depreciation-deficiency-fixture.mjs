import {chicagoToday} from './depreciation-filing-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function recordDeficiency(page,file,{name,wording,amount='',due='',reference='CARRIER-NOTICE-4'}){
  const panel=file.area.getByRole('region',{name:'Carrier depreciation deficiencies',exact:true});
  await panel.getByRole('combobox',{name:'Filing for deficiency',exact:true}).selectOption(file.filing.data.filingId);
  await panel.getByLabel('Deficiency item name',{exact:true}).fill(name);
  await panel.getByLabel('Carrier request wording',{exact:true}).fill(wording);
  await panel.getByLabel('Carrier deficiency reference',{exact:true}).fill(reference);
  await panel.getByLabel('Deficiency notice date',{exact:true}).fill(chicagoToday());
  await panel.getByLabel('Deficiency due date',{exact:true}).fill(due);
  await panel.getByLabel('Amount stated by carrier',{exact:true}).fill(amount);
  await panel.getByRole('combobox',{name:'Deficiency evidence source',exact:true}).selectOption('external_reference');
  await panel.getByLabel('External evidence reference',{exact:true}).fill('Carrier letter '+reference);
  const {event}=await savedCommand(page,file.base,()=>button(panel,'Save carrier deficiency').click());
  return {panel,event,article:panel.getByRole('article',{name:'Carrier deficiency '+name,exact:true})};
}
