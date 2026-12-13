import assert from 'node:assert/strict';
import {createMortgageCase} from './mortgage-case-fixture.mjs';
import {addLenderDocument,completeLenderDocument} from './mortgage-document-fixture.mjs';
import {sampleSignedFile} from './sample-signed-file.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function createLenderPacket(page,fixture){
  const state=await createMortgageCase(page,fixture),date=fixture.claim.data.lossDate;
  const invoice=await addLenderDocument(page,state,{name:'Install invoice',owner:'Roofing office',source:'Lender case letter section A',requested:date});
  const waiver=await addLenderDocument(page,state,{name:'Supplier waiver',owner:'Supplier',source:'Lender case letter section B',requested:date});
  const inspection=await addLenderDocument(page,state,{name:'Inspection report',owner:'Inspector',source:'Lender case letter section C',requested:date});
  const doc=await sampleSignedFile(page,fixture,'packet-invoice','Synthetic invoice evidence delivered to the lender.');
  const first=await completeLenderDocument(page,state,invoice,date,doc);
  const second=await completeLenderDocument(page,state,waiver,date,{reference:'Received original waiver W-42'});
  const packets=state.area.getByRole('region',{name:'Lender packet deliveries',exact:true});
  const check=name=>packets.getByRole('checkbox',{name:'Include '+name+' in lender packet',exact:true});
  assert.equal(await check(inspection.name).count(),0);
  await check(invoice.name).check();await check(waiver.name).check();
  const reference='LENDER-RECEIPT-904';
  await packets.getByLabel('Lender packet recipient',{exact:true}).fill('Synthetic lender desk');
  await packets.getByRole('combobox',{name:'Lender delivery channel',exact:true}).selectOption('lender_portal');
  await packets.getByLabel('Lender delivery date',{exact:true}).fill(date);
  await packets.getByLabel('Lender delivery reference',{exact:true}).fill(reference);
  const {event}=await savedCommand(page,state.base,()=>button(packets,'Record lender packet delivery').click());
  const article=packets.getByRole('article',{name:'Lender packet '+reference,exact:true});
  await article.waitFor();
  assert.equal(event.data.packetId,event.id);
  return {...state,invoice,waiver,inspection,doc,first,second,packets,deliveryReference:reference,packet:event,article};
}
