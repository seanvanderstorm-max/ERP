import test from 'node:test';
import assert from 'node:assert/strict';
import {packetReviewCommand,validReadiness,verifyPacketReviewHistory} from '../src/lib/depreciation-packet-review.mjs';
const pin=n=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),revision:n,sha256:n.toString(16).padStart(64,'0')});
const packet={event:pin(3),version:1,actor:'Preparer'},missing={itemId:pin(2).id,itemName:'Final invoice',kind:'missing'};
const awaiting={status:'awaiting_review',packet:pin(3),packetVersion:1,review:null,issues:[],canAccept:true,canReturn:true};
const report={revision:3,sha256:pin(3).sha256,file:{fileId:pin(1).id},requestPackets:{latest:packet},packetReview:awaiting};
const prepare={...pin(3),action:'prepare_packet',actor:'Preparer',data:{version:1}},createdAt='2026-11-21T16:00:00Z';
const data={packet:pin(3),packetVersion:1,decision:'return',reason:'Attach the invoice.\nVerify date.'};
const review={...pin(4),action:'review_packet',actor:'Reviewer',createdAt,data},entry={...data,event:pin(4),actor:'Reviewer',createdAt};
test('the preparer cannot review and a missing document permits only a return',()=>{
  assert.throws(()=>packetReviewCommand(report,'accept','OK','Preparer'));
  const incomplete={...awaiting,issues:[missing],canAccept:false};
  assert.ok(validReadiness(incomplete,packet));assert.equal(validReadiness({...incomplete,canAccept:true},packet),false);
  assert.throws(()=>packetReviewCommand({...report,packetReview:incomplete},'accept','Reviewed','Reviewer'));
  assert.equal(packetReviewCommand({...report,packetReview:incomplete},'return',data.reason,'Reviewer').reason,data.reason);
});
test('returned packets keep the precise independent source, a fresh edition requires its own reviewer',()=>{
  const history={items:[entry]},returned={...awaiting,status:'returned',canAccept:false,canReturn:false,review:entry};
  assert.ok(validReadiness(returned,packet,history));assert.ok(verifyPacketReviewHistory(history,[prepare,review]));
  assert.equal(verifyPacketReviewHistory(history,[prepare,{...review,actor:'Preparer'}]),false);
  assert.equal(verifyPacketReviewHistory(history,[prepare,{...review,data:{...data,reason:'Other wording'}}]),false);
  const next={version:2,event:pin(5),actor:'Preparer'};
  assert.ok(validReadiness({...awaiting,packetVersion:2,packet:pin(5)},next,history));
  assert.equal(validReadiness({...returned,packetVersion:2,packet:pin(5)},next,history),false);
  assert.equal(verifyPacketReviewHistory(history,[prepare,{...pin(5),actor:'Preparer',action:'prepare_packet',data:{version:2}},review]),false);
});
