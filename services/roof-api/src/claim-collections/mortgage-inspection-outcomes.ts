import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {checklistZone} from './mortgage-checklist.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {sourceDay} from './mortgage-endorsements.js';
import {caseConflict} from './mortgage-errors.js';
import {sourceParagraph} from './mortgage-draws.js';

export const isInspectionOutcome=(action:string)=>action==='record_inspection_outcome'||action==='retract_inspection_outcome';
const outcomes=['passed','conditional','failed','completed_without_determination','not_performed'];
function outcomeFacts(p:V){return {outcomeDate:p.outcomeDate,outcome:p.outcome,reportedBy:p.reportedBy,findings:p.findings,evidence:p.evidence};}
export function resultInput(p:V):V{
  const record=p.action==='record_inspection_outcome';
  exact(p,['action','expectedRevision','expectedSha256','inspectionId','appointmentSha256',
    ...(record?['outcomeDate','outcome','reportedBy','findings','evidence']:['outcomeSha256','reason','sourceReference'])]);
  if(!sha(p.appointmentSha256)||!record&&!sha(p.outcomeSha256))return bad('Select the exact appointment and outcome being corrected.');
  if(record&&!outcomes.includes(p.outcome))return bad('Select the observed inspection result.');
  const facts=record?{outcomeDate:sourceDay(p.outcomeDate),outcome:p.outcome,reportedBy:wording(p.reportedBy,200,'the person or desk reporting the outcome'),
    findings:sourceParagraph(p.findings,1000,'the actual inspection findings'),evidence:collectionEvidence(p.evidence)}:
    {outcomeSha256:p.outcomeSha256,reason:wording(p.reason,500,'the reason for retracting this outcome'),sourceReference:wording(p.sourceReference,200,'the correction source')};
  return {action:p.action,...headPin(p),inspectionId:id(p.inspectionId),appointmentSha256:p.appointmentSha256,...facts};
}
export function inspectionResultFacts(cmd:V,record:V|null,eventId:string,createdAt:string):V{
  const inspection=(record?.inspections?.items as V[]|undefined)?.find(v=>v.inspectionId===cmd.inspectionId);
  const slot=(inspection?.appointments as V[]|undefined)?.find(v=>v.event.sha256===cmd.appointmentSha256);
  if(!slot)return caseConflict('Select the exact scheduled appointment on this inspection.');
  const subject={inspectionId:cmd.inspectionId,appointment:slot.event};
  if(cmd.action==='record_inspection_outcome'){
    if(slot.activeOutcome)return caseConflict('This appointment already has a recorded outcome. Review its evidence before correcting it.');
    if(cmd.outcomeDate>calendarDay(createdAt,checklistZone))return bad('The actual inspection outcome date must be through today.');
    return {...subject,outcomeId:eventId,...outcomeFacts(cmd)};
  }
  const active=slot.activeOutcome;
  if(!active||active.event.sha256!==cmd.outcomeSha256)return caseConflict('Select the current recorded outcome for this appointment.');
  return {...subject,outcomeId:active.outcomeId,outcomeSha256:cmd.outcomeSha256,reason:cmd.reason,sourceReference:cmd.sourceReference};
}
export function retainedResultCommand(e:V){
  const d=e.data,facts=e.action==='record_inspection_outcome'?outcomeFacts(d):{outcomeSha256:d.outcomeSha256,reason:d.reason,sourceReference:d.sourceReference};
  return resultInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,inspectionId:d.inspectionId,appointmentSha256:d.appointment.sha256,...facts});
}
export function projectInspectionResult(record:V,e:V){
  const d=e.data,event={id:e.id,revision:e.revision,sha256:e.sha256},stamp={event,actor:e.actor,createdAt:e.createdAt};
  const items=(record.inspections.items as V[]).map(inspection=>{
    if(inspection.inspectionId!==d.inspectionId)return inspection;
    const appointments=(inspection.appointments as V[]).map(slot=>{
      if(slot.event.sha256!==d.appointment.sha256)return slot;
      const prior:V[]=slot.outcomeHistory??[];
      if(e.action==='record_inspection_outcome'){
        const activeOutcome={outcomeId:d.outcomeId,appointment:d.appointment,...outcomeFacts(d),status:'recorded',...stamp,retraction:null};
        return {...slot,activeOutcome,outcomeHistory:[...prior,activeOutcome]};
      }
      const retraction={reason:d.reason,sourceReference:d.sourceReference,...stamp};
      return {...slot,activeOutcome:null,outcomeHistory:prior.map(r=>r.outcomeId===d.outcomeId?{...r,status:'retracted',retraction}:r)};
    });
    const current=appointments.at(-1)!.activeOutcome,status=!current?'scheduled':current.outcome==='not_performed'?'not_performed':'completed';
    return {...inspection,appointments,status};
  });
  return {...record,inspections:{items,count:items.length}};
}
