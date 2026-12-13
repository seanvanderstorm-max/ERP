import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {createApp} from '../src/http/app.js';
import {deficiencyFixture} from './helpers/depreciation-deficiency.js';
import {fileHead} from './helpers/depreciation-file.js';

async function filedQuestion(){
  const f=await deficiencyFixture();
  try{
    const r=await f.post(f.F,f.request);assert.equal(r.statusCode,201,r.body);const a=r.json().event;
    const s=await f.post(f.F,{...f.request,...fileHead(a),itemName:'Flashing proof',requestText:'Send completed wall flashing photo'});assert.equal(s.statusCode,201,s.body);const b=s.json().event;
    const reply={action:'record_deficiency_reply',...fileHead(b),deficiencyId:a.id,deficiencySha256:a.sha256,filingSha256:f.filed.sha256,replyDate:f.filing.filedDate,
      replyText:'Sent corrected images.\nNorth roof slope shown.',recipientName:'Carrier property desk',deliveryReference:'Portal R-23',evidence:{kind:'external_reference',reference:'Photo set N-2',sha256:null}};
    return {...f,a,b,reply};
  }catch(e){await f.close();throw e;}
}
test('corrected evidence addresses one specific filed request and stays awaiting carrier confirmation until an actual dated response closes it',async()=>{
  const f=await filedQuestion();
  try{
    const empty=(await f.get(f.F)).json();assert.deepEqual(empty.replySummary,{awaitingReplyCount:2,awaitingCarrierCount:0,resolvedCount:0});
    assert.equal((await f.post(f.F,{...f.reply,filingSha256:f.edition.sha256})).statusCode,409);
    assert.equal((await f.post(f.F,{...f.reply,deficiencySha256:f.b.sha256})).statusCode,409);
    const key=randomUUID(),sent=await f.post(f.F,f.reply,key);assert.equal(sent.statusCode,201,sent.body);const old=sent.json().event;
    let dto=(await f.get(f.F)).json(),item=dto.deficiencies.items[0];assert.equal(item.status,'awaiting_carrier');assert.equal(dto.deficiencies.openCount,2);
    assert.equal(item.activeReply.deficiency.sha256,f.a.sha256);assert.equal(item.activeReply.filing.sha256,f.filed.sha256);assert.equal(item.resolution,null);
    assert.deepEqual(dto.replySummary,{awaitingReplyCount:1,awaitingCarrierCount:1,resolvedCount:0});assert.equal(dto.deficiencies.items[1].status,'open');
    assert.equal((await f.post(f.F,{...f.reply,...fileHead(old)})).statusCode,409);
    const proof=await f.file(f.job.id,'north-slope.pdf'),next=await f.post(f.F,{...f.reply,...fileHead(old),deliveryReference:'Portal R-24',evidence:proof});
    assert.equal(next.statusCode,201,next.body);const n=next.json().event;
    const cannotVoid={action:'void_deficiency',...fileHead(n),deficiencyId:f.a.id,deficiencySha256:f.a.sha256,reason:'Mistaken request',sourceReference:'Correction'};
    assert.equal((await f.post(f.F,cannotVoid)).statusCode,409);
    const resolve={action:'resolve_deficiency',...fileHead(n),deficiencyId:f.a.id,replySha256:n.sha256,confirmationDate:f.filing.filedDate,reason:'Carrier accepted corrected north slope proof',
      evidence:{kind:'external_reference',reference:'Carrier confirmation 75',sha256:null}};
    assert.equal((await f.post(f.F,{...resolve,replySha256:old.sha256})).statusCode,409);
    const complete=await f.post(f.F,resolve);assert.equal(complete.statusCode,201,complete.body);const final=complete.json().event;
    dto=(await f.get(f.F)).json();item=dto.deficiencies.items[0];assert.deepEqual(dto.replySummary,{awaitingReplyCount:1,awaitingCarrierCount:0,resolvedCount:1});
    assert.equal(dto.deficiencies.openCount,1);assert.equal(dto.deficiencies.resolvedCount,1);assert.equal(item.status,'resolved');assert.equal(item.requestText,f.request.requestText);
    assert.equal(item.resolution.reply.sha256,n.sha256);assert.equal(item.resolution.event.sha256,final.sha256);assert.deepEqual(item.replies[1].evidence,proof);
    assert.equal(dto.filings.current.totalRequestedCents,'25000');assert.deepEqual((await f.get('/handoff')).json().report.depreciationFile.file.deficiencies,dto.deficiencies);
    assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).depreciationFileEvents?.slice(-3).map(r=>r.event.id),[old.id,n.id,final.id]);
    assert.deepEqual((await f.post(f.F,f.reply,key)).json().event,old);
  }finally{await f.close();}
});
test('an erroneous reply can be retracted and replaced; a real carrier withdrawal retains the sent reply and prevents further action',async()=>{
  const f=await filedQuestion(),limited=createApp({pool:f.db.pool,authenticate:async()=>({...f.writer,grants:f.writer.grants.filter(g=>g!=='documents:read')})});
  try{
    const file=await f.file(f.job.id,'correction.pdf'),cmd={...f.reply,evidence:file};
    assert.equal((await limited.inject({method:'POST',url:f.url+f.F,headers:{authorization:'staff','idempotency-key':randomUUID()},payload:cmd})).statusCode,403);
    assert.equal((await f.post(f.F,{...cmd,replyDate:'2010-01-01'})).statusCode,400);assert.equal((await f.post(f.F,{...cmd,deliveryReference:''})).statusCode,400);
    const results=await Promise.all([f.post(f.F,cmd),f.post(f.F,cmd)]);assert.deepEqual(results.map(v=>v.statusCode).sort(),[201,409]);const e=results.find(r=>r.statusCode===201)!.json().event;
    const correction={action:'void_deficiency_reply',...fileHead(e),deficiencyId:f.a.id,replySha256:e.sha256,reason:'Wrong original attachment named',sourceReference:'Mailroom correction'};
    const v=await f.post(f.F,correction);assert.equal(v.statusCode,201,v.body);const hand=(await f.get(f.F)).json().deficiencies.items[0];
    assert.equal(hand.status,'open');assert.equal(hand.activeReply,null);assert.equal(hand.replies[0].voided.event.sha256,v.json().event.sha256);
    const sent=await f.post(f.F,{...f.reply,...fileHead(v.json().event)});assert.equal(sent.statusCode,201,sent.body);const next=sent.json().event;
    const withdrew=await f.post(f.F,{action:'withdraw_deficiency',...fileHead(next),deficiencyId:f.a.id,deficiencySha256:f.a.sha256,withdrawnDate:f.filing.filedDate,
      reason:'Carrier no longer requires photos',evidence:f.reply.evidence});assert.equal(withdrew.statusCode,201,withdrew.body);
    const dto=(await f.get(f.F)).json();assert.equal(dto.deficiencies.items[0].status,'withdrawn');assert.equal(dto.deficiencies.items[0].activeReply.event.sha256,next.sha256);
    assert.equal(dto.deficiencies.items[0].resolution,null);assert.equal(dto.replySummary.resolvedCount,0);
    assert.equal((await f.post(f.F,{...f.reply,...fileHead(withdrew.json().event),deliveryReference:'R-30'})).statusCode,409);
  }finally{await limited.close();await f.close();}
});
