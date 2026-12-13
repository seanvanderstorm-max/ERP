import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {eventPin} from '../src/lib/collection-applications.mjs';
import {followupCommand,validDisputeFollowups,validFollowupEvent} from '../src/lib/collection-dispute-followup.mjs';

const d={disputeId:randomUUID(),disputedDate:'2026-11-05',revision:1,sha256:'a'.repeat(64),status:'open'},view={dispute:d,canAssignFollowup:true};
const initial={ownerName:'Collections desk',evidenceRequest:'Payer correspondence.\r\nBank remittance copy.',nextAction:'Speak with the named carrier representative.',dueDate:'2026-11-10',reason:''};
function entry(command,prior){
  const {action,expectedRevision,expectedSha256,...facts}=command;
  const e={id:randomUUID(),revision:expectedRevision+1,sha256:String(expectedRevision).repeat(64),previousSha256:expectedSha256,action,actor:'Office operator',
    createdAt:'2026-11-08T13:00:00Z',data:{...facts,prior:prior?.event??null}};
  return {event:e,projection:{...e.data,actor:e.actor,createdAt:e.createdAt,event:eventPin(e)}};
}
test('an initial named owner can be assigned a past due date distinct from the recorder',()=>{
  const c=followupCommand(view,initial);assert.equal(c.reason,null);assert.equal(c.ownerName,'Collections desk');assert.equal(c.evidenceRequest,'Payer correspondence.\nBank remittance copy.');
  assert.throws(()=>followupCommand(view,{...initial,dueDate:'2026-11-04'}));assert.throws(()=>followupCommand({...view,canAssignFollowup:false},initial));
  assert.throws(()=>followupCommand(view,{...initial,evidenceRequest:' '}));
});
test('a reasoned date-only revision retains a prior owner and records the exact prior assignment',()=>{
  const first=entry(followupCommand(view,initial),null),orig=first.projection;
  const detail={...view,dispute:{...d,revision:2,sha256:orig.event.sha256,followups:{items:[orig],current:orig}}};
  const changed={...initial,dueDate:'2026-11-14',reason:'Carrier requested four additional days.'},c=followupCommand(detail,changed);
  assert.equal(c.expectedSha256,orig.event.sha256);assert.throws(()=>followupCommand(detail,{...initial,reason:'No actual change'}));
  const second=entry(c,orig),current=second.projection,state={...d,followups:{items:[orig,current],current}};
  assert.equal(validDisputeFollowups(state),true);assert.equal(validFollowupEvent(second.event,state),true);assert.equal(orig.dueDate,'2026-11-10');
  assert.equal(validDisputeFollowups({...state,followups:{items:[orig,{...current,prior:null}],current:{...current,prior:null}}}),false);
  assert.equal(validFollowupEvent({...second.event,data:{...second.event.data,ownerName:'Someone else'}},state),false);
});
