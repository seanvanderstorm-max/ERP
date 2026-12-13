import test from 'node:test';
import assert from 'node:assert/strict';
import {lenderPacketCommand,validPacketList,verifyPacketSource} from '../src/lib/mortgage-lender-packets.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=n=>String(n).repeat(64),today='2026-11-20';
const meta={actor:'collector',createdAt:'2026-11-19T20:00:00Z'},pin=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const request=(n,name)=>({...meta,id:id(n),revision:n,sha256:sha(n),action:'request_document',data:{itemId:id(n),documentName:name,ownerName:'Owner',requestedDate:null,dueDate:null,sourceReference:'Lender letter'}});
const first=request(2,'Agreement'),second=request(3,'Photos');
const complete=(r,n,evidence)=>({...meta,id:id(n),revision:n,sha256:sha(n),action:'complete_document',data:{itemId:r.id,requestSha256:r.sha256,completedDate:'2026-11-18',evidence}});
const a=complete(first,4,{kind:'external_reference',reference:'Desk copy',sha256:null}),b=complete(second,5,{kind:'job_document',documentId:id(26),versionId:id(27),sha256:sha(9)});
const row=(r,e)=>({itemId:r.id,documentName:r.data.documentName,ownerName:r.data.ownerName,request:pin(r),completion:pin(e),completedDate:e.data.completedDate,evidence:e.data.evidence});
const packet={...meta,id:id(6),revision:6,sha256:sha(6),action:'deliver_packet',data:{packetId:id(6),recipientName:'Lender desk',channel:'courier',
  deliveredDate:'2026-11-19',deliveryReference:'Proof 7',documents:[row(second,b),row(first,a)]}};
const observed={...packet.data,...meta,status:'recorded',receipt:pin(packet),voided:null};
const state={count:1,items:[observed]};
const item=(r,e)=>({itemId:r.id,status:'completed',completion:{event:pin(e),evidence:e.data.evidence,completedDate:e.data.completedDate}});
const report={case:{},canDeliverPacket:true,canVoidPacketObservation:true,revision:6,sha256:packet.sha256,packets:state,documentChecklist:{asOfDate:today,items:[item(first,a),item(second,b)]}};
const ref=e=>({itemId:e.data.itemId,completionSha256:e.sha256});
const form={recipientName:'Lender desk',channel:'courier',deliveredDate:'2026-11-19',deliveryReference:'Proof 7',documents:[ref(b),ref(a)]};
test('packet intake preserves selected order and pins each checked-off item to its own receipt',()=>{
  assert.deepEqual(lenderPacketCommand(report,form,true).documents,[ref(b),ref(a)]);
  assert.throws(()=>lenderPacketCommand(report,form,false),/read access/);
  for(const edit of [{documents:[]},{documents:[ref(a),ref(a)]},{documents:[{...ref(a),completionSha256:b.sha256}]},{deliveredDate:'2026-11-17'},{deliveredDate:'2026-11-21'}])
    assert.throws(()=>lenderPacketCommand(report,{...form,...edit},true));
});
test('handoff verifies selected documents from historical receipts and keeps a sourced void with the original delivery',()=>{
  const sources=[first,second,a,b,packet];
  assert.ok(validPacketList(state));assert.ok(verifyPacketSource(state,sources));
  const bad=structuredClone(sources);bad.at(-1).data.documents[0].evidence.versionId=id(32);
  assert.equal(verifyPacketSource(state,bad),false);
  const cmd=lenderPacketCommand({...report,canDeliverPacket:false},{packetId:packet.id,reason:'Tracking belongs to another delivery',sourceReference:'Courier inquiry'},false);
  assert.equal(cmd.packetSha256,packet.sha256);
  const v={...meta,id:id(7),sha256:sha(7),revision:7,action:cmd.action,data:{packetId:cmd.packetId,packetSha256:cmd.packetSha256,reason:cmd.reason,sourceReference:cmd.sourceReference}};
  const corrected={...state,items:[{...observed,status:'voided',voided:{...meta,reason:cmd.reason,sourceReference:cmd.sourceReference,event:pin(v)}}]};
  assert.ok(verifyPacketSource(corrected,[...sources,v]));
  assert.equal(verifyPacketSource(state,[...sources,v]),false);
});
