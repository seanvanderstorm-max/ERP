import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {createApp} from '../src/http/app.js';
import {fileHead} from './helpers/depreciation-file.js';
import {depreciationPacketFixture} from './helpers/depreciation-packet.js';

const review=(packet:Record<string,any>,decision:string,reason:string,h=packet)=>({action:'review_packet',...fileHead(h),packetVersion:packet.data.version,packetSha256:packet.sha256,decision,reason});
test('independent reviewers can return an incomplete edition and accept only a corrected edition with current evidence; each decision remains reproducible',async()=>{
  const f=await depreciationPacketFixture();
  try{
    assert.equal((await f.get(f.F)).json().packetReview.status,'no_packet');
    const partial={...f.packet,evidence:[f.packet.evidence[0]!],requests:[{...f.packet.requests[0]!,evidenceItemIds:[f.a.id]}]},a=(await f.post(f.F,partial)).json().event;
    let state=(await f.get(f.F,'reviewer')).json().packetReview;assert.equal(state.canReturn,true);assert.equal(state.canAccept,false);
    assert.deepEqual(state.issues,[{itemId:f.b.id,itemName:'Paid final invoice',kind:'missing'}]);assert.equal((await f.get(f.F)).json().packetReview.canReturn,false);
    assert.equal((await f.post(f.F,review(a,'return','Self review'))).statusCode,409);
    assert.equal((await f.post(f.F,review(a,'accept','Reviewed incomplete proof'),randomUUID(),'reviewer')).statusCode,409);
    const key=randomUUID(),returnCmd=review(a,'return','Include the paid invoice.\nUse the clean signed copy.');
    const returned=await f.post(f.F,returnCmd,key,'reviewer');assert.equal(returned.statusCode,201,returned.body);const r=returned.json().event;
    assert.equal(r.data.packet.sha256,a.sha256);assert.equal(r.actor,f.reviewer.subject);assert.equal((await f.get(f.F)).json().packetReview.status,'returned');
    const corrected=await f.post(f.F,{...f.packet,...fileHead(r),priorPacketSha256:a.sha256,reason:'Included the paid invoice'});assert.equal(corrected.statusCode,201,corrected.body);const b=corrected.json().event;
    state=(await f.get(f.F,'reviewer')).json().packetReview;assert.equal(state.status,'awaiting_review');assert.deepEqual(state.issues,[]);assert.equal(state.canAccept,true);
    assert.equal((await f.post(f.F,review(a,'accept','First version',b),randomUUID(),'reviewer')).statusCode,409);
    const approved=await f.post(f.F,review(b,'accept','Compared both documents and lines'),randomUUID(),'reviewer');assert.equal(approved.statusCode,201,approved.body);const accepted=approved.json().event;
    const view=(await f.get(f.F)).json();assert.equal(view.packetReview.status,'accepted');assert.equal(view.packetReview.review.event.sha256,accepted.sha256);
    assert.deepEqual(view.file.packetReviews.items.map((v:Record<string,any>)=>[v.packet.sha256,v.decision]),[[a.sha256,'return'],[b.sha256,'accept']]);
    assert.deepEqual((await f.post(f.F,returnCmd,key,'reviewer')).json().event,r);assert.equal((await f.post(f.F,review(b,'return','Cannot replace acceptance',accepted),randomUUID(),'reviewer')).statusCode,409);
    const later=await f.post(f.F,{...f.packet,...fileHead(accepted),title:'Updated third customer edition',priorPacketSha256:b.sha256,reason:'Added reference to corrected cover'});
    assert.equal(later.statusCode,201,later.body);assert.equal((await f.get(f.F)).json().packetReview.status,'awaiting_review');
    assert.deepEqual((await f.get('/handoff')).json().report.depreciationFile.file.packetReviews,view.file.packetReviews);
    assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).depreciationFileEvents?.filter(v=>v.event.action==='review_packet').map(v=>v.event.id),[r.id,accepted.id]);
  }finally{await f.close();}
});
test('scoped independent decisions require private evidence access, detect withdrawn or replaced proof, and support just one concurrent decision per edition',async()=>{
  const f=await depreciationPacketFixture(),limited=createApp({pool:f.db.pool,authenticate:async()=>({...f.reviewer,grants:f.reviewer.grants.filter(g=>g!=='documents:read')})});
  try{
    const packet=(await f.post(f.F,f.packet)).json().event,limitedRead=await limited.inject({url:f.url+f.F,headers:{authorization:'x'}});
    assert.equal(limitedRead.json().packetReview.canAccept,false);assert.equal(limitedRead.json().packetReview.canReturn,false);
    assert.equal((await limited.inject({method:'POST',url:f.url+f.F,headers:{authorization:'x','idempotency-key':randomUUID()},payload:review(packet,'accept','Review') } )).statusCode,403);
    const retract=(await f.post(f.F,{action:'retract_completion_evidence',...fileHead(packet),itemId:f.a.id,completionSha256:f.aReceipt.sha256,reason:'Photo replacement requested',sourceReference:'New inspector finding'})).json().event;
    const withdraw=(await f.post(f.F,{action:'withdraw_evidence_item',...fileHead(retract),itemId:f.b.id,requirementSha256:f.b.sha256,reason:'Invoice no longer required',sourceReference:'Carrier revised requirements'})).json().event;
    const state=(await f.get(f.F,'reviewer')).json().packetReview;
    assert.deepEqual(state.issues.map((i:Record<string,any>)=>i.kind),['stale','withdrawn']);assert.equal(state.canAccept,false);assert.equal(state.canReturn,true);
    assert.equal((await f.post(f.F,review(packet,'accept','Old proof',withdraw),randomUUID(),'reviewer')).statusCode,409);
    assert.equal((await f.post(f.F,review(packet,'return','  ',withdraw),randomUUID(),'reviewer')).statusCode,400);
    assert.equal((await f.post(f.F,review(packet,'return','Wrong role',withdraw),randomUUID(),'reader')).statusCode,403);
    const cmd=review(packet,'return','Update the lender paperwork',withdraw),both=await Promise.all([f.post(f.F,cmd,randomUUID(),'reviewer'),f.post(f.F,cmd,randomUUID(),'reviewer')]);
    assert.deepEqual(both.map(r=>r.statusCode).sort(),[201,409]);assert.equal((await f.get(f.F)).json().file.packetReviews.items.length,1);
  }finally{await limited.close();await f.close();}
});
