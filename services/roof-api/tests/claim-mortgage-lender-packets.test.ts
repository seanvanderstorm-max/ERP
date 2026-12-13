import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {createApp} from '../src/http/app.js';
import {caseHead,lenderPacketFixture} from './helpers/lender-packet.js';

test('a lender packet records actual delivery and the exact selected receipts in packet order, leaving the unrelated missing invoice open',async()=>{
  const f=await lenderPacketFixture();
  const limited=createApp({pool:f.db.pool,authenticate:async()=>({...f.writer,grants:f.writer.grants.filter(g=>g!=='documents:read')})});
  try{
    const {cmd}=f;
    assert.equal((await f.get(f.C,'reader')).json().canDeliverPacket,false);
    for(const cases of [{documents:[]},{documents:[cmd.documents[0],cmd.documents[0]]},{channel:'random'},{deliveredDate:'9999-01-01'},{deliveredDate:'1990-01-01'},{recipientName:''}])
      assert.equal((await f.post(f.C,{...cmd,...cases})).statusCode,400);
    for(const selection of [{itemId:f.extra.id,completionSha256:f.completeA.sha256},{itemId:f.a.id,completionSha256:f.completeB.sha256}])
      assert.equal((await f.post(f.C,{...cmd,documents:[selection]})).statusCode,409);
    assert.equal((await limited.inject({url:f.url+f.C,method:'POST',headers:{authorization:'user','idempotency-key':randomUUID()},payload:cmd})).statusCode,403);
    const key=randomUUID(),race=await Promise.all([f.post(f.C,cmd,key),f.post(f.C,cmd,key)]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[200,201]);const receipt=race[0]!.json().event;
    const {packets,documentChecklist}= (await f.get(f.C)).json();assert.equal(packets.count,1);const delivered=packets.items[0];
    assert.equal(delivered.receipt.sha256,receipt.sha256);assert.equal(delivered.packetId,receipt.id);assert.equal(delivered.recipientName,cmd.recipientName);
    assert.equal(delivered.channel,'courier');assert.equal(delivered.deliveryReference,cmd.deliveryReference);assert.equal(delivered.deliveredDate,cmd.deliveredDate);
    assert.deepEqual(delivered.documents.map((d:Record<string,any>)=>[d.documentName,d.itemId,d.request.sha256,d.completion.sha256,d.evidence]),
      [['Inspection photo',f.b.id,f.b.sha256,f.completeB.sha256,f.proof],['Waiver A',f.a.id,f.a.sha256,f.completeA.sha256,f.file]]);
    assert.equal(documentChecklist.openCount,1);assert.equal(documentChecklist.items.find((v:Record<string,any>)=>v.itemId===f.extra.id).status,'outstanding');
    assert.equal((await f.post(f.C,{...cmd,...caseHead(receipt),deliveryReference:'TRACKING  #FX 205'})).statusCode,409);
    const followup=await f.post(f.C,{...cmd,...caseHead(receipt),documents:[cmd.documents[0]],channel:'email',deliveryReference:'Customer copy 99'});assert.equal(followup.statusCode,201,followup.body);
    const end=(await f.get(f.C)).json().packets;assert.deepEqual(end.items[0],delivered);assert.equal(end.items[1].documents.length,1);
    assert.deepEqual((await f.get('/handoff')).json().report.mortgageCases[0].case.packets,end);assert.deepEqual((await f.post(f.C,cmd,key)).json().event,receipt);
    assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).mortgageCaseEvents?.slice(-2).map(v=>v.event.id),[receipt.id,followup.json().event.id]);
  }finally{await limited.close();await f.close();}
});
test('voiding one mistaken observation preserves its file list; a corrected observed delivery has a new receipt and superseded hashes cannot target a different packet',async()=>{
  const f=await lenderPacketFixture();
  try{
    const one=await f.post(f.C,f.cmd);assert.equal(one.statusCode,201,one.body);const receipt=one.json().event;
    const voiding={action:'void_packet_observation',...caseHead(receipt),packetId:receipt.id,packetSha256:receipt.sha256,reason:'Tracking was entered for the wrong envelope.',sourceReference:'Dispatch log correction L7'};
    assert.equal((await f.post(f.C,{...voiding,packetSha256:'d'.repeat(64)})).statusCode,409);
    const contenders=await Promise.all([f.post(f.C,voiding),f.post(f.C,voiding)]);assert.deepEqual(contenders.map(r=>r.statusCode).sort(),[201,409]);const voided=contenders.find(r=>r.statusCode===201)!.json().event;
    assert.equal((await f.get(f.C)).json().canVoidPacketObservation,false);
    const corrected=await f.post(f.C,{...f.cmd,...caseHead(voided),recipientName:'Verified loss-draft office',documents:[f.cmd.documents[0]]});assert.equal(corrected.statusCode,201,corrected.body);
    const view=(await f.get(f.C)).json().packets;assert.deepEqual(view.items.map((v:Record<string,any>)=>[v.status,v.documents.length]),[['voided',2],['recorded',1]]);
    assert.equal(view.items[0].voided.event.sha256,voided.sha256);assert.equal(view.items[0].voided.reason,voiding.reason);assert.equal(view.items[0].recipientName,f.cmd.recipientName);
    assert.notEqual(view.items[0].receipt.id,view.items[1].receipt.id);assert.equal(view.items[1].recipientName,'Verified loss-draft office');
    assert.deepEqual((await f.get(f.C+'/history?beforeRevision='+voided.revision)).json().items[0],receipt);
  }finally{await f.close();}
});
