import test from 'node:test';
import assert from 'node:assert/strict';
import {custodyCommand,validCustodyState,verifyCustodySource} from '../src/lib/mortgage-custody.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=n=>String(n).repeat(64),pin=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const currentTime=Date.parse('2026-11-21T20:00:00Z'),checkDate='2026-11-17';
const initial={items:[],currentCustodian:null,latestHandoff:null};
const report={case:{heldCheck:{checkDate,holder:'Bank on check'}},canManageCustody:true,custody:initial,revision:1,sha256:sha(1)};
const form={releasedBy:'Front desk',receivedBy:'Courier',localTime:'2026-11-20T11:30',offset:'-06:00',sourceReference:'Log 4'};
const e={id:id(2),revision:2,sha256:sha(2),actor:'collector',createdAt:'2026-11-20T18:30:00Z',action:'transfer_custody',
  data:{handoffId:id(2),releasedBy:form.releasedBy,receivedBy:form.receivedBy,sourceReference:form.sourceReference,transferredAt:'2026-11-20T11:30:00-06:00',
    transferredAtUtc:'2026-11-20T17:30:00.000Z',previousHandoff:null}};
const row={...e.data,actor:e.actor,createdAt:e.createdAt,receipt:pin(e),status:'recorded',voided:null},custody={items:[row],currentCustodian:form.receivedBy,latestHandoff:pin(e)};
test('physical handoffs use the observed releasing party and a known offset, including a calendar date across midnight UTC',()=>{
  assert.ok(validCustodyState(initial));assert.equal(initial.currentCustodian,null);
  assert.equal(custodyCommand(report,form,currentTime).transferredAt,e.data.transferredAt);
  assert.equal(custodyCommand(report,{...form,localTime:'2026-11-18T03:00',offset:'+14:00'},currentTime).transferredAt,'2026-11-18T03:00:00+14:00');
  for(const bad of [{receivedBy:'  FRONT   DESK '},{offset:'-00:00'},{offset:'+14:05'},{offset:'local'},{localTime:'2026-11-16T12:00'},{localTime:'2026-11-22T03:00'}])
    assert.throws(()=>custodyCommand(report,{...form,...bad},currentTime));
  assert.ok(validCustodyState(custody));assert.ok(verifyCustodySource(custody,[e],checkDate));
  assert.throws(()=>custodyCommand({...report,custody},{...form,receivedBy:'Bank'},currentTime));
  assert.throws(()=>custodyCommand({...report,custody},{...form,releasedBy:'Courier',receivedBy:'Bank',localTime:'2026-11-20T12:00',offset:'+02:00'},currentTime));
});
test('voiding the latest physical handoff restores the previous custody state and retains the original evidence',()=>{
  const v={...e,id:id(3),revision:3,sha256:sha(3),action:'void_custody_handoff',data:{handoffId:e.id,handoffSha256:e.sha256,reason:'Wrong check',sourceReference:'Correction 5'}};
  const voided={...row,status:'voided',voided:{reason:v.data.reason,sourceReference:v.data.sourceReference,actor:v.actor,createdAt:v.createdAt,event:pin(v)}};
  const state={items:[voided],currentCustodian:null,latestHandoff:null};
  assert.ok(verifyCustodySource(state,[e,v],checkDate));
  assert.equal(verifyCustodySource({...state,currentCustodian:form.receivedBy},[e,v],checkDate),false);
  assert.equal(verifyCustodySource(state,[e,{...v,data:{...v.data,handoffSha256:sha(4)}}],checkDate),false);
  assert.equal(custodyCommand({...report,custody},{handoffId:e.id,reason:v.data.reason,sourceReference:v.data.sourceReference},currentTime).handoffSha256,e.sha256);
});
