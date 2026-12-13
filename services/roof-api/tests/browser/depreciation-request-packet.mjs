import assert from 'node:assert/strict';
import {createDepreciationPacket,reviseDepreciationPacket} from './depreciation-packet-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyRequestPacket(page,fixture){
  const file=await createDepreciationPacket(page,fixture,{withExtra:true});
  const second=await reviseDepreciationPacket(page,file,{amount:'620.00',reason:'Field office removed a duplicated $30.25 charge.',attachExtra:true});
  assert.equal(second.data.totalRequestedCents,'62000');
  await button(file.packets,'Browse depreciation packets').click();
  await file.packets.getByRole('combobox',{name:'Earlier packet version',exact:true}).selectOption('1');
  await file.packets.getByRole('combobox',{name:'Later packet version',exact:true}).selectOption('2');
  const [deltaResponse]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===file.base+'/packets/compare'),
    button(file.packets,'Compare depreciation packet versions').click()]);
  assert.equal(deltaResponse.status(),200,await deltaResponse.text());
  const delta=await deltaResponse.json();assert.equal(delta.requestedDifferenceCents,'-3025');
  assert.equal(delta.changedRequests.find(i=>i.code==='ROOF').status,'changed');
  assert.equal(delta.changedEvidence.find(i=>i.itemId===file.extra.data.itemId).status,'added');
  const comparison=file.packets.getByRole('region',{name:'Depreciation packet comparison',exact:true});
  await comparison.getByText(/Change in total requested.*−\$30\.25/).waitFor();
  await comparison.getByText(/Completion certificate · Added/).waitFor();
  const [sourceResponse]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===file.base+'/packets/1'),
    button(file.packets,'Open depreciation packet 1').click()]);
  const {packet:original}=await sourceResponse.json();
  assert.equal(original.totalRequestedCents,'65025');assert.equal(original.event.sha256,file.event.sha256);
  assert.equal(original.evidence.length,1);
  assert.ok(JSON.stringify(original.evidence).includes(file.receipt.sha256));
  const retained=file.packets.getByRole('region',{name:'Saved depreciation packet version 1',exact:true});
  await retained.getByText(/\$650\.25/).first().waitFor();
  console.log('P7IV signed-in Chromium built a $650.25 depreciation request, revised it to $620 with a second completion document, and verified the signed difference, new attachment and original preparation evidence.');
}
