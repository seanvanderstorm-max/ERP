import {makeAcceptedPacket} from './depreciation-review-fixture.mjs';
import {reviseDepreciationPacket} from './depreciation-packet-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export function chicagoToday(){
  return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
}
export async function fileAcceptedPacket(page,fixture,{newerDraft=false,reference='DEPR-PORTAL-62'}={}){
  const data=await makeAcceptedPacket(page,fixture);
  const revised=newerDraft?await reviseDepreciationPacket(page,data,{amount:'600.25',reason:'Reconcile the amount on the next proposed packet.'}):null;
  const filings=data.area.getByRole('region',{name:'Depreciation filing receipts',exact:true});
  await filings.getByRole('combobox',{name:'Accepted packet to file',exact:true}).selectOption('1');
  await filings.getByLabel('Carrier filing reference',{exact:true}).fill(reference);
  await filings.getByLabel('Actual filing date',{exact:true}).fill(chicagoToday());
  await filings.getByRole('combobox',{name:'Filing channel',exact:true}).selectOption('carrier_portal');
  await filings.getByLabel('Filing recipient',{exact:true}).fill('Carrier recovery desk');
  await filings.getByRole('combobox',{name:'Filing evidence source',exact:true}).selectOption('external_reference');
  await filings.getByLabel('External evidence reference',{exact:true}).fill('Carrier portal confirmation page '+reference);
  const {event:filing}=await savedCommand(page,data.base,()=>button(filings,'Record filing receipt').click());
  const article=filings.getByRole('article',{name:'Filing receipt '+reference,exact:true});
  return {...data,filing,filings,article,revised,reference};
}
