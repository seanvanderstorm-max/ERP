import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionText,collectionEvidence,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
export const inspectionOutcomeNames={passed:'Passed',conditional:'Conditional',failed:'Failed',completed_without_determination:'Completed without a determination',not_performed:'Not performed'};
export const inspectionStatusNames={scheduled:'Scheduled',completed:'Completed',not_performed:'Not performed'};
const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const text=v=>typeof v==='string'&&Boolean(v.trim());
const pin=v=>v&&id(v.id)&&Number.isSafeInteger(v.revision)&&v.revision>0&&hash(v.sha256);
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const pinEvent=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const resultFields=['outcomeDate','outcome','reportedBy','findings','evidence'];
const validResult=d=>d&&Object.hasOwn(inspectionOutcomeNames,d.outcome)&&validDueDate(d.outcomeDate)&&text(d.reportedBy)&&text(d.findings)&&validCollectionEvidence(d.evidence);
export function validOutcomeChange(e){
  const d=e?.data;if(!d||!id(d.inspectionId)||!pin(d.appointment))return false;
  if(e.action==='record_inspection_outcome')return d.outcomeId===e.id&&validResult(d);
  return e.action==='retract_inspection_outcome'&&id(d.outcomeId)&&hash(d.outcomeSha256)&&text(d.reason)&&text(d.sourceReference);
}
export function validSlotOutcomes(slot){
  if(!Object.hasOwn(slot,'outcomeHistory'))return slot.activeOutcome==null;
  if(!Array.isArray(slot.outcomeHistory))return false;
  let active=null,prior=slot.event.revision;
  for(const entry of slot.outcomeHistory){
    if(!entry||!validResult(entry)||!same(entry.appointment,slot.event)||!pin(entry.event)||entry.event.id!==entry.outcomeId||entry.event.revision<=prior||
      !text(entry.actor)||!Number.isFinite(Date.parse(entry.createdAt))||active)return false;
    prior=entry.event.revision;
    if(entry.status==='recorded'&&entry.retraction===null){active=entry;continue;}
    const r=entry.retraction;
    if(entry.status!=='retracted'||!r||!pin(r.event)||r.event.revision<=prior||!text(r.reason)||!text(r.sourceReference)||!text(r.actor)||!Number.isFinite(Date.parse(r.createdAt)))return false;
    prior=r.event.revision;
  }
  return same(active,slot.activeOutcome);
}
export function slotStatus(slot){
  return !slot?.activeOutcome?'scheduled':slot.activeOutcome.outcome==='not_performed'?'not_performed':'completed';
}
export function outcomeCommand(report,inspection,slot,form){
  if(!report.canManageInspections||!report.case)throw Error('Reopen this mortgage case to review inspection access.');
  const current=report.inspections.items.find(i=>i.inspectionId===inspection.inspectionId)?.appointments.find(s=>same(s.event,slot.event));
  if(!current)throw Error('Select a retained appointment revision.');
  const head={expectedRevision:report.revision,expectedSha256:report.sha256,inspectionId:inspection.inspectionId,appointmentSha256:current.event.sha256};
  if(form.retract){
    if(!current.activeOutcome||current.activeOutcome.event.sha256!==form.outcomeSha256)throw Error('Review the current outcome on this appointment revision.');
    return {...head,action:'retract_inspection_outcome',outcomeSha256:form.outcomeSha256,reason:collectionText(form.reason,500,'the retraction reason'),sourceReference:collectionText(form.sourceReference,200,'the retraction source')};
  }
  if(current.activeOutcome)throw Error('This appointment revision already has a recorded outcome.');
  if(!Object.hasOwn(inspectionOutcomeNames,form.outcome)||!validDueDate(form.outcomeDate)||form.outcomeDate>report.documentChecklist.asOfDate)throw Error('Choose the observed outcome and its actual date through today.');
  const findings=form.findings.replace(/\r\n?/g,'\n').trim();
  if(!findings||findings.length>1000||/\p{Cc}/u.test(findings.replaceAll('\n','')))throw Error('Enter the observed findings in 1 to 1,000 printable characters.');
  return {...head,action:'record_inspection_outcome',outcomeDate:form.outcomeDate,outcome:form.outcome,reportedBy:collectionText(form.reportedBy,200,'the outcome reporter'),findings,evidence:collectionEvidence(form.evidence)};
}
export function verifyOutcomeSources(state,events){
  const slots=new Map();
  for(const e of events){
    const d=e.data;
    if(['schedule_inspection','reschedule_inspection'].includes(e.action))slots.set(e.sha256,{id:d.inspectionId,event:pinEvent(e),history:[]});
    if(!['record_inspection_outcome','retract_inspection_outcome'].includes(e.action))continue;
    if(!validOutcomeChange(e))return false;
    const slot=slots.get(d.appointment.sha256);if(!slot||slot.id!==d.inspectionId||!same(slot.event,d.appointment))return false;
    const previous=slot.history.at(-1),audit={actor:e.actor,createdAt:e.createdAt,event:pinEvent(e)};
    if(e.action==='record_inspection_outcome'){
      if(previous?.status==='recorded')return false;
      const facts=Object.fromEntries(resultFields.map(k=>[k,d[k]]));
      slot.history.push({...facts,...audit,outcomeId:e.id,appointment:d.appointment,status:'recorded',retraction:null});
    }else{
      if(previous?.status!=='recorded'||previous.event.sha256!==d.outcomeSha256||previous.outcomeId!==d.outcomeId)return false;
      previous.status='retracted';previous.retraction={...audit,reason:d.reason,sourceReference:d.sourceReference};
    }
  }
  if(!state)return ![...slots.values()].some(s=>s.history.length);
  return state.items.every(i=>i.appointments.every(s=>{
    const expected=slots.get(s.event.sha256)?.history??[],actual=s.outcomeHistory??[];
    return actual.length===expected.length&&expected.every((v,n)=>Object.keys(v).every(k=>same(v[k],actual[n][k])));
  }));
}
