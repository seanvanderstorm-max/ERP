import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {createApp} from '../src/http/app.js';
import {fileHead} from './helpers/depreciation-file.js';
import {depreciationPacketFixture} from './helpers/depreciation-packet.js';

test('correcting a depreciation request packet preserves original amounts and private evidence, with explicit per-line and per-attachment edition differences',async()=>{
  const f=await depreciationPacketFixture();
  try{
    const before=(await f.get(f.F)).json();assert.deepEqual(before.requestPackets,{latest:null,count:0});assert.equal(before.canPreparePacket,true);
    const cmd={...f.packet,evidence:[f.packet.evidence[0]!],requests:[{...f.packet.requests[0]!,evidenceItemIds:[f.a.id]}]},key=randomUUID();
    const first=await f.post(f.F,cmd,key);assert.equal(first.statusCode,201,first.body);const a=first.json().event,original=(await f.get(f.F+'/packets/1')).json().packet;
    assert.equal(original.version,1);assert.equal(original.previous,null);assert.equal(original.totalRequestedCents,'25000');assert.equal(original.statement.sha256,before.file.statement.sha256);
    assert.deepEqual(original.evidence[0].evidence,f.proof);assert.equal(original.evidence[0].completion.sha256,f.aReceipt.sha256);assert.equal(original.pendingRequirements[0].itemId,f.b.id);
    const correction={...f.packet,...fileHead(a),priorPacketSha256:a.sha256,reason:'Added actual final invoice and separated accessory amount',note:'Reviewed invoice.\nRoof photo previously retained.',
      evidence:[f.packet.evidence[1]!,f.packet.evidence[0]!],requests:[{...f.packet.requests[0]!,amountCents:'22000'},{code:'AC',description:'Accessories',amountCents:'2400',evidenceItemIds:[f.b.id]}]};
    const changed=await f.post(f.F,correction);assert.equal(changed.statusCode,201,changed.body);const b=changed.json().event;
    const delta=(await f.get(f.F+'/packets/compare?fromVersion=1&toVersion=2')).json();assert.equal(delta.requestedDifferenceCents,'-600');assert.deepEqual(delta.from,original);
    assert.equal(delta.to.previous.sha256,a.sha256);assert.deepEqual(delta.changedRequests.map((r:Record<string,any>)=>[r.code,r.status]),[['RF','changed'],['AC','added']]);
    assert.deepEqual(delta.changedEvidence.map((r:Record<string,any>)=>[r.itemId,r.status]),[[f.b.id,'added']]);
    assert.deepEqual(delta.to.evidence.map((r:Record<string,any>)=>r.itemId),[f.b.id,f.a.id]);assert.equal(delta.to.pendingRequirements.length,0);
    const retract=await f.post(f.F,{action:'retract_completion_evidence',...fileHead(b),itemId:f.a.id,completionSha256:f.aReceipt.sha256,reason:'More detailed photograph arrived',
      sourceReference:'Replacement photo instructions'});assert.equal(retract.statusCode,201,retract.body);
    assert.deepEqual((await f.get(f.F+'/packets/1')).json().packet,original);assert.deepEqual((await f.get(f.F+'/packets/2')).json().packet,delta.to);
    assert.deepEqual((await f.post(f.F,cmd,key)).json().event,a);
    const page=(await f.get(f.F+'/packets?limit=1')).json();assert.equal(page.items[0].version,2);assert.equal(page.nextBeforeVersion,2);
    assert.equal((await f.get(f.F+'/packets?limit=1&beforeVersion=2')).json().items[0].version,1);assert.equal((await f.get(f.F+'/packets/3')).statusCode,404);
    const handoff=(await f.get('/handoff')).json().report.depreciationFile;assert.deepEqual(handoff.file.requestPackets,{count:2,latest:delta.to});
    assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).depreciationFileEvents?.filter(v=>v.event.action==='prepare_packet').map(v=>v.event.id),[a.id,b.id]);
  }finally{await f.close();}
});
test('packet preparation requires actual selected evidence, a supported amount within the source ceiling, independent document access and exact preceding edition',async()=>{
  const f=await depreciationPacketFixture(),limited=createApp({pool:f.db.pool,authenticate:async()=>({...f.writer,grants:f.writer.grants.filter(g=>g!=='documents:read')})});
  try{
    const row=f.packet.requests[0]!,cmd=f.packet;
    for(const bad of [{requests:[]},{evidence:[]},{requests:[{...row,amountCents:'0'}]},{requests:[{...row,evidenceItemIds:[randomUUID()]}]},
      {requests:[row,{...row,code:'rf'}]},{evidence:[cmd.evidence[0],cmd.evidence[0]]},{reason:'An initial edition has no predecessor'}]){
      assert.equal((await f.post(f.F,{...cmd,...bad})).statusCode,400);
    }
    assert.equal((await f.post(f.F,{...cmd,requests:[{...row,amountCents:'78001'}]})).statusCode,409);
    assert.equal((await f.post(f.F,{...cmd,evidence:[{itemId:f.a.id,completionSha256:f.bReceipt.sha256},cmd.evidence[1]]})).statusCode,409);
    assert.equal((await limited.inject({url:f.url+f.F,method:'POST',headers:{authorization:'staff','idempotency-key':randomUUID()},payload:cmd})).statusCode,403);
    const readOnly=(await f.get(f.F,'reader')).json();assert.equal(readOnly.canPreparePacket,false);
    const race=await Promise.all([f.post(f.F,cmd),f.post(f.F,{...cmd,title:'Concurrent first edition'})]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);
    const saved=race.find(r=>r.statusCode===201)!.json().event,prior={...cmd,...fileHead(saved),title:saved.data.title,reason:'Correction',priorPacketSha256:saved.sha256};
    assert.equal((await f.post(f.F,prior)).statusCode,409);
    assert.equal((await f.post(f.F,{...prior,title:'Updated title',priorPacketSha256:f.aReceipt.sha256})).statusCode,409);
    const safe={...prior,title:'Invoice-only request',evidence:[cmd.evidence[1]!],requests:[{...row,evidenceItemIds:[f.b.id]}]};
    const ok=await limited.inject({url:f.url+f.F,method:'POST',headers:{authorization:'staff','idempotency-key':randomUUID()},payload:safe});
    assert.equal(ok.statusCode,201,ok.body);assert.equal(ok.json().event.data.evidence[0].evidence.kind,'external_reference');
  }finally{await limited.close();await f.close();}
});
