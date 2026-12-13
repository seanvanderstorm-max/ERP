import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {statedInstant} from './mortgage-custody.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';
import {caseConflict} from './mortgage-errors.js';

export const isInspectionSchedule=(action:string)=>action==='schedule_inspection'||action==='reschedule_inspection';
export const emptyInspections=()=>({items:[] as V[],count:0});

function slot(p:V){
  return {scheduledDate:p.scheduledDate,scheduledAt:p.scheduledAt,inspectorName:p.inspectorName,location:p.location,sourceReference:p.sourceReference};
}
export function inspectionInput(p:V):V{
  const first=p.action==='schedule_inspection';
  exact(p,['action','expectedRevision','expectedSha256','termsSha256','scheduledDate','scheduledAt','inspectorName','location','sourceReference',
    ...(first?['drawId','inspectionReference']:['inspectionId','appointmentSha256','reason'])]);
  if(!sha(p.termsSha256)||!first&&!sha(p.appointmentSha256))return bad('Choose the current draw terms and appointment being scheduled.');
  const scheduledDate=sourceDay(p.scheduledDate),scheduledAt=p.scheduledAt===null?null:statedInstant(p.scheduledAt);
  if(scheduledAt!==null&&scheduledAt.slice(0,10)!==scheduledDate)return bad('The appointment time must fall on the stated local appointment date.');
  const subject=first?{drawId:id(p.drawId),inspectionReference:wording(p.inspectionReference,100,'the inspection reference')}:
    {inspectionId:id(p.inspectionId),appointmentSha256:p.appointmentSha256,reason:wording(p.reason,500,'the reason for rescheduling')};
  return {action:p.action,...headPin(p),...subject,termsSha256:p.termsSha256,scheduledDate,scheduledAt,
    inspectorName:wording(p.inspectorName,200,'the inspector or scheduling desk'),location:p.location===null?null:wording(p.location,200,'the appointment location'),
    sourceReference:wording(p.sourceReference,200,'the appointment source reference')};
}
export function inspectionFacts(cmd:V,record:V|null,eventId:string):V{
  if(!record)return caseConflict('Open the mortgage case before recording an inspection.');
  const first=cmd.action==='schedule_inspection',inspections:V[]=record.inspections?.items??[];
  const prior=first?null:inspections.find(i=>i.inspectionId===cmd.inspectionId);
  if(!first&&(!prior||prior.appointment.sha256!==cmd.appointmentSha256||!['scheduled','not_performed'].includes(prior.status)))return caseConflict('Select the current scheduled or missed appointment on this case.');
  const drawId=prior?.drawId??cmd.drawId,draw=(record.draws?.items as V[]|undefined)?.find(i=>i.drawId===drawId);
  if(!draw||draw.terms.sha256!==cmd.termsSha256)return caseConflict('Select the current lender terms for the inspection’s draw.');
  if(first&&inspections.some(i=>i.drawId===drawId&&payeeKey(i.inspectionReference)===payeeKey(cmd.inspectionReference)))
    return caseConflict('This draw already has an inspection with this reference.');
  const scheduledAtUtc=cmd.scheduledAt===null?null:new Date(cmd.scheduledAt).toISOString();
  if(prior&&prior.scheduledDate===cmd.scheduledDate&&prior.scheduledAt===cmd.scheduledAt&&prior.inspectorName===cmd.inspectorName&&prior.location===cmd.location)
    return caseConflict('Change the date, time, inspector or location to reschedule this appointment.');
  return {inspectionId:prior?.inspectionId??eventId,inspectionReference:prior?.inspectionReference??cmd.inspectionReference,drawId,drawReference:draw.drawReference,terms:draw.terms,
    ...slot(cmd),scheduledAtUtc,previousAppointment:prior?.appointment??null,reason:cmd.reason??null};
}
export function retainedInspectionCommand(e:V){
  const d=e.data,subject=e.action==='schedule_inspection'?{drawId:d.drawId,inspectionReference:d.inspectionReference}:
    {inspectionId:d.inspectionId,appointmentSha256:d.previousAppointment.sha256,reason:d.reason};
  return inspectionInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,termsSha256:d.terms.sha256,...slot(d),...subject});
}
export function projectInspection(record:V,e:V){
  const prior:V[]=record.inspections?.items??[],d=e.data,event={id:e.id,revision:e.revision,sha256:e.sha256};
  const current={...slot(d),scheduledAtUtc:d.scheduledAtUtc};
  const saved={...current,terms:d.terms,event,reason:d.reason,actor:e.actor,createdAt:e.createdAt};
  const items=e.action==='schedule_inspection'?[...prior,{inspectionId:d.inspectionId,inspectionReference:d.inspectionReference,drawId:d.drawId,
    drawReference:d.drawReference,status:'scheduled',...current,appointment:event,appointments:[saved]}]:
    prior.map(i=>i.inspectionId!==d.inspectionId?i:{...i,...current,status:'scheduled',appointment:event,appointments:[...i.appointments,saved]});
  return {...record,inspections:{items,count:items.length}};
}
