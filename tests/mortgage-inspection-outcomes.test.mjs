import test from 'node:test';
import assert from 'node:assert/strict';
import {outcomeCommand,validSlotOutcomes,verifyOutcomeSources,slotStatus} from '../src/lib/mortgage-inspection-outcomes.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=n=>String(n).repeat(64),pin=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const schedule=(n,inspectionId)=>({id:id(n),revision:n,sha256:sha(n),action:n===2?'schedule_inspection':'reschedule_inspection',data:{inspectionId}});
const first=schedule(2,id(2)),next=schedule(3,id(2)),slots=[{event:pin(first)},{event:pin(next)}],inspection={inspectionId:first.id,appointments:slots};
const report={case:{},revision:3,sha256:sha(3),canManageInspections:true,inspections:{items:[inspection]},documentChecklist:{asOfDate:'2026-11-20'}};
const evidence={kind:'external_reference',reference:'Visit note',sha256:null};
const draft={outcome:'conditional',outcomeDate:'2026-11-18',reportedBy:'Inspector',findings:'Flashings require verification',evidence:{...evidence,sha256:''}};
const audit={actor:'collector',createdAt:'2026-11-20T15:00:00Z'};
const recorded={...audit,id:id(4),revision:4,sha256:sha(4),action:'record_inspection_outcome',data:{outcomeId:id(4),inspectionId:inspection.inspectionId,
  appointment:pin(first),outcomeDate:draft.outcomeDate,outcome:draft.outcome,reportedBy:draft.reportedBy,findings:draft.findings,evidence}};
const {inspectionId,...saved}=recorded.data;
const active={...saved,...audit,event:pin(recorded),status:'recorded',retraction:null};
const enriched={...slots[0],outcomeHistory:[active],activeOutcome:active};
test('an older appointment can receive sourced evidence without marking its replacement complete',()=>{
  const req=outcomeCommand(report,inspection,slots[0],draft);
  assert.equal(req.appointmentSha256,first.sha256);assert.equal(req.inspectionId,inspection.inspectionId);assert.deepEqual(req.evidence,evidence);
  assert.throws(()=>outcomeCommand(report,inspection,slots[0],{...draft,outcomeDate:'2026-11-21'}));
  assert.ok(validSlotOutcomes(enriched));assert.equal(slotStatus(enriched),'completed');assert.equal(slotStatus(slots[1]),'scheduled');
  const state={items:[{...inspection,appointments:[enriched,slots[1]]}]};
  assert.ok(verifyOutcomeSources(state,[first,next,recorded]));
  assert.equal(verifyOutcomeSources(state,[first,next,{...recorded,data:{...recorded.data,appointment:pin(next)}}]),false);
});
test('a sourced retraction recovers the exact slot and retains prior evidence',()=>{
  const undo={...audit,id:id(5),revision:5,sha256:sha(5),action:'retract_inspection_outcome',data:{inspectionId:inspection.inspectionId,
    appointment:pin(first),outcomeId:recorded.id,outcomeSha256:recorded.sha256,reason:'Wrong visit',sourceReference:'Inspection supervisor'}};
  const retracted={...active,status:'retracted',retraction:{...audit,event:pin(undo),reason:undo.data.reason,sourceReference:undo.data.sourceReference}};
  const old={event:pin(first),outcomeHistory:[retracted],activeOutcome:null},state={items:[{...inspection,appointments:[old,slots[1]]}]};
  assert.ok(validSlotOutcomes(old));assert.ok(verifyOutcomeSources(state,[first,next,recorded,undo]));
  assert.equal(verifyOutcomeSources(state,[first,next,recorded,{...undo,data:{...undo.data,outcomeSha256:sha(9)}}]),false);
  assert.equal(slotStatus({activeOutcome:{outcome:'not_performed'}}),'not_performed');
  assert.equal(validSlotOutcomes({...old,activeOutcome:active}),false);
});
