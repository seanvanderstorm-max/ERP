import assert from 'node:assert/strict';
import {openEvidenceChecklist,addEvidenceRequirement,saveCompletionEvidence} from './depreciation-evidence-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function createDepreciationPacket(page,fixture,{withExtra=false}={}){
  const file=await openEvidenceChecklist(page,fixture);
  const proof=await addEvidenceRequirement(page,file,'Final invoice','Carrier settlement notice clause 1','Collections');
  const receipt=await saveCompletionEvidence(page,fixture,file,proof,{reference:'FINAL-INVOICE-A',note:'Office verified the completed roofing work.'});
  let extra=null;
  if(withExtra){
    const item=await addEvidenceRequirement(page,file,'Completion certificate','Carrier request for completion certificate');
    extra=await saveCompletionEvidence(page,fixture,file,item,{reference:'SIGNED-CERT-7',note:'Company received the signed completion certificate.'});
  }
  const packets=file.area.getByRole('region',{name:'Depreciation request packets',exact:true});
  await button(packets,'Prepare depreciation packet').click();
  await packets.getByLabel('Depreciation packet title',{exact:true}).fill('Roof completion request');
  await packets.getByLabel('Packet preparation note',{exact:true}).fill('Request includes the invoiced roof scope.');
  await packets.getByRole('checkbox',{name:'Include evidence Final invoice',exact:true}).check();
  await packets.getByLabel('Request code 1',{exact:true}).fill('ROOF');
  await packets.getByLabel('Request description 1',{exact:true}).fill('Completed roofing work');
  await packets.getByLabel('Request amount 1',{exact:true}).fill('650.25');
  await packets.getByRole('checkbox',{name:'Request 1 evidence Final invoice',exact:true}).check();
  const {event}=await savedCommand(page,file.base,()=>button(packets,'Save depreciation packet').click());
  assert.equal(event.data.totalRequestedCents,'65025');
  return {...file,packets,event,proof,receipt,extra};
}
export async function reviseDepreciationPacket(page,packet,{amount,reason,attachExtra=false}){
  const {packets}=packet;await button(packets,'Revise depreciation packet').click();
  await packets.getByLabel('Request amount 1',{exact:true}).fill(amount);
  if(attachExtra)await packets.getByRole('checkbox',{name:'Include evidence Completion certificate',exact:true}).check();
  await packets.getByLabel('Packet revision reason',{exact:true}).fill(reason);
  const {event}=await savedCommand(page,packet.base,()=>button(packets,'Save depreciation packet').click());return event;
}
