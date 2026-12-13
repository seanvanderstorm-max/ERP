import {collectionText} from './mortgage-endorsements.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {utcTime} from './mortgage-custody.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
import {slotStatus,validSlotOutcomes} from './mortgage-inspection-outcomes.mjs';
const id=v=>typeof v==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const text=v=>typeof v==='string'&&Boolean(v.trim());
const pin=v=>v&&id(v.id)&&Number.isSafeInteger(v.revision)&&v.revision>0&&digest(v.sha256);
const fields=['scheduledDate','scheduledAt','scheduledAtUtc','inspectorName','location','sourceReference'];
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const pinEvent=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
function validSlot(s){
  return s&&validDueDate(s.scheduledDate)&&text(s.inspectorName)&&(s.location===null||text(s.location))&&text(s.sourceReference)&&
    (s.scheduledAt===null?s.scheduledAtUtc===null:typeof s.scheduledAt==='string'&&s.scheduledAt.startsWith(s.scheduledDate+'T')&&utcTime(s.scheduledAt)!==null&&utcTime(s.scheduledAt)===s.scheduledAtUtc);
}
export function validInspectionChange(e){
  const d=e?.data;
  if(!validSlot(d)||!id(d.inspectionId)||!text(d.inspectionReference)||!id(d.drawId)||!text(d.drawReference)||!pin(d.terms))return false;
  if(e.action==='schedule_inspection')return d.inspectionId===e.id&&d.reason===null&&d.previousAppointment===null;
  return e.action==='reschedule_inspection'&&pin(d.previousAppointment)&&text(d.reason);
}
export function validInspectionState(state,draws){
  if(!state||!Array.isArray(state.items)||state.count!==state.items.length)return false;
  const byDraw=new Map(draws.items.map(d=>[d.drawId,d])),seen=new Set();
  for(const i of state.items){
    const draw=i&&byDraw.get(i.drawId);
    if(!draw||!id(i.inspectionId)||seen.has(i.inspectionId)||draw.drawReference!==i.drawReference||!text(i.inspectionReference)||
      !validSlot(i)||!pin(i.appointment)||!Array.isArray(i.appointments)||!i.appointments.length)return false;
    seen.add(i.inspectionId);let prior=0;
    for(const s of i.appointments){
      if(!validSlot(s)||!pin(s.terms)||!draw.revisions.some(r=>same(r.event,s.terms))||!pin(s.event)||!validSlotOutcomes(s)||s.event.revision<=prior||
        !Number.isFinite(Date.parse(s.createdAt))||!text(s.actor)||(prior===0?s.event.id!==i.inspectionId||s.reason!==null:!text(s.reason)))return false;
      prior=s.event.revision;
    }
    const latest=i.appointments.at(-1);
    if(i.status!==slotStatus(latest)||!same(latest.event,i.appointment)||!fields.every(k=>i[k]===latest[k]))return false;
  }
  return true;
}
export function inspectionCommand(report,draw,form){
  if(!report.canManageInspections||!report.case)throw Error('Reopen the mortgage case to review inspection access.');
  if(draw.terms.sha256!==form.termsSha256)throw Error('The draw terms changed. Reopen the appointment entry to review them.');
  const scheduledDate=form.scheduledDate;
  if(!validDueDate(scheduledDate))throw Error('Enter the actual appointment date.');
  let scheduledAt=null;
  if(form.localTime||form.offset.trim()){
    if(!form.localTime||!form.offset.trim())throw Error('Enter both the stated time and its known UTC offset, or leave both empty for a date-only appointment.');
    const t=form.localTime.length===5?form.localTime+':00':form.localTime;
    scheduledAt=scheduledDate+'T'+t+form.offset.trim().toUpperCase();
    if(!utcTime(scheduledAt))throw Error('Enter a valid local time and a known UTC offset.');
  }
  const data={expectedRevision:report.revision,expectedSha256:report.sha256,termsSha256:draw.terms.sha256,scheduledDate,scheduledAt,
    inspectorName:collectionText(form.inspectorName,200,'the inspector or desk'),location:form.location.trim()?collectionText(form.location,200,'the inspection location'):null,
    sourceReference:collectionText(form.sourceReference,200,'the appointment source')};
  if(form.inspectionId){
    const i=report.inspections.items.find(i=>i.inspectionId===form.inspectionId&&i.drawId===draw.drawId);
    if(!['scheduled','not_performed'].includes(i?.status)||i.appointment.sha256!==form.appointmentSha256)throw Error('The appointment changed. Reopen its latest details before rescheduling.');
    if(['scheduledDate','scheduledAt','inspectorName','location'].every(k=>data[k]===i[k]))throw Error('Change the appointment date, time, inspector or location before saving a reschedule.');
    return {...data,action:'reschedule_inspection',inspectionId:i.inspectionId,appointmentSha256:i.appointment.sha256,reason:collectionText(form.reason,500,'the reschedule reason')};
  }
  return {...data,action:'schedule_inspection',drawId:draw.drawId,inspectionReference:collectionText(form.inspectionReference,100,'the inspection reference')};
}
export function verifyInspectionSources(state,events,draws){
  const expected=new Map(),currentTerms=new Map();
  for(const e of events){
    const d=e.data;
    if(['record_draw_terms','revise_draw_terms'].includes(e.action))currentTerms.set(d.drawId,pinEvent(e));
    if(!['schedule_inspection','reschedule_inspection'].includes(e.action))continue;
    if(!validInspectionChange(e)||!same(d.terms,currentTerms.get(d.drawId)))return false;
    let slots=expected.get(d.inspectionId);
    if(e.action==='schedule_inspection'){if(slots)return false;slots=[];expected.set(d.inspectionId,slots);}
    else if(!slots||!same(slots.at(-1).event,d.previousAppointment))return false;
    const facts=Object.fromEntries(fields.map(k=>[k,d[k]]));slots.push({...facts,terms:d.terms,reason:d.reason,actor:e.actor,createdAt:e.createdAt,event:pinEvent(e)});
  }
  if(!state)return expected.size===0;
  return validInspectionState(state,draws??{items:[]})&&state.count===expected.size&&state.items.every(i=>{
    const slots=expected.get(i.inspectionId);
    return slots&&slots.length===i.appointments.length&&slots.every((r,n)=>Object.keys(r).every(k=>same(r[k],i.appointments[n][k])));
  });
}
