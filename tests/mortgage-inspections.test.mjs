import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectionCommand,validInspectionState,verifyInspectionSources} from '../src/lib/mortgage-inspections.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=n=>String(n).repeat(64),pin=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const facts={actor:'collector',createdAt:'2026-11-20T18:00:00Z'},term={id:id(2),revision:2,sha256:sha(2),action:'record_draw_terms',data:{drawId:id(2)}};
const draw={drawId:term.id,drawReference:'Draw A',terms:pin(term),revisions:[{event:pin(term)}]},draws={items:[draw]};
const report={case:{},revision:2,sha256:term.sha256,draws,inspections:{items:[],count:0},canManageInspections:true};
const form={termsSha256:draw.terms.sha256,inspectionReference:'Schedule 3',scheduledDate:'2026-12-01',localTime:'',offset:'',inspectorName:'Desk A',location:'',sourceReference:'Lender calendar'};
const appointment=(n,slot,prev=null)=>({...facts,id:id(n),revision:n,sha256:sha(n),action:prev?'reschedule_inspection':'schedule_inspection',data:{
  ...slot,inspectionId:prev?.data.inspectionId??id(n),inspectionReference:form.inspectionReference,drawId:draw.drawId,drawReference:draw.drawReference,
  terms:draw.terms,previousAppointment:prev?pin(prev):null,reason:prev?'Moved earlier':null}});
const daySlot={scheduledDate:'2026-12-01',scheduledAt:null,scheduledAtUtc:null,inspectorName:'Desk A',location:null,sourceReference:'Lender calendar'};
const timedSlot={...daySlot,scheduledDate:'2026-11-24',scheduledAt:'2026-11-24T14:00:00-06:00',scheduledAtUtc:'2026-11-24T20:00:00.000Z'};
const one=appointment(3,daySlot),two=appointment(4,timedSlot,one);
const saved=(slot,e)=>({...slot,...facts,event:pin(e),terms:draw.terms,reason:e.data.reason});
const item={drawId:draw.drawId,drawReference:draw.drawReference,inspectionId:one.id,inspectionReference:form.inspectionReference,status:'scheduled',
  ...timedSlot,appointment:pin(two),appointments:[saved(daySlot,one),saved(timedSlot,two)]};
test('date-only and fixed-offset inspection appointments retain the chosen draw terms and never invent a time',()=>{
  assert.equal(inspectionCommand(report,draw,form).scheduledAt,null);
  const timed=inspectionCommand(report,draw,{...form,scheduledDate:timedSlot.scheduledDate,localTime:'14:00',offset:'-06:00'});
  assert.equal(timed.scheduledAt,timedSlot.scheduledAt);
  for(const change of [{localTime:'14:00'},{offset:'-06:00'},{scheduledDate:'2026-02-30'},{termsSha256:sha(7)}])
    assert.throws(()=>inspectionCommand(report,draw,{...form,...change}));
});
test('a reschedule may move earlier, preserves its predecessor and cannot be attached to a sibling draw',()=>{
  const state={items:[item],count:1};
  assert.ok(validInspectionState(state,draws));assert.ok(verifyInspectionSources(state,[term,one,two],draws));
  assert.equal(verifyInspectionSources(state,[term,one,{...two,data:{...two.data,previousAppointment:pin(term)}}],draws),false);
  assert.equal(validInspectionState({count:1,items:[{...item,drawId:id(9)}]},draws),false);
  assert.equal(validInspectionState({count:1,items:[{...item,scheduledAtUtc:'2026-11-24T14:00:00.000Z'}]},draws),false);
  const edit={...form,inspectionId:item.inspectionId,appointmentSha256:item.appointment.sha256,reason:'Customer available',scheduledDate:'2026-11-23'};
  assert.equal(inspectionCommand({...report,inspections:state},draw,edit).appointmentSha256,two.sha256);
  assert.throws(()=>inspectionCommand({...report,inspections:state},draw,{...edit,appointmentSha256:one.sha256}));
});
