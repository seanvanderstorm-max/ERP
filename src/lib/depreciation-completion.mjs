import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionText,collectionEvidence,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
import {submissionCalendarDate} from './supplement-submission.mjs';

export const completionNames={require_evidence_item:'Evidence required',record_completion_evidence:'Evidence recorded',
  retract_completion_evidence:'Evidence retracted',withdraw_evidence_item:'Requirement withdrawn'};
const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const hash=v=>typeof v==='string'&&/^[a-f\d]{64}$/.test(v);
const text=(v,max)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v);
const pin=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const validPin=e=>e&&id(e.id)&&hash(e.sha256)&&Number.isSafeInteger(e.revision)&&e.revision>1;
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const stamp=e=>({actor:e.actor,createdAt:e.createdAt,event:pin(e)});
const correction=e=>e&&validPin(e.event)&&text(e.reason,500)&&text(e.sourceReference,200)&&text(e.actor,500)&&Number.isFinite(Date.parse(e.createdAt));
const completion=e=>e&&validCollectionEvidence(e.evidence)&&(e.note===null||text(e.note,500))&&
  (e.completedDate===null||validDueDate(e.completedDate)&&Number.isFinite(Date.parse(e.createdAt))&&e.completedDate<=submissionCalendarDate(e.createdAt,'America/Chicago'));
export function validCompletionEvent(e){
  const d=e?.data;if(!d||!id(d.itemId))return false;
  switch(e.action){
    case 'require_evidence_item':return d.itemId===e.id&&text(d.itemName,200)&&text(d.requirementReference,200)&&(d.ownerName===null||text(d.ownerName,200));
    case 'record_completion_evidence':return hash(d.requirementSha256)&&completion({...d,createdAt:e.createdAt});
    case 'retract_completion_evidence':return hash(d.completionSha256)&&text(d.reason,500)&&text(d.sourceReference,200);
    case 'withdraw_evidence_item':return hash(d.requirementSha256)&&text(d.reason,500)&&text(d.sourceReference,200);
    default:return false;
  }
}
export function validCompletionList(s){
  if(!Array.isArray(s?.items))return false;
  const seen=new Set(),counts={outstanding:0,completed:0,withdrawn:0};
  for(const item of s.items){
    if(!item||!validPin(item.requirement)||item.requirement.id!==item.itemId||seen.has(item.itemId)||!text(item.itemName,200)||!text(item.requirementReference,200)||
      item.ownerName!==null&&!text(item.ownerName,200)||!Array.isArray(item.completionHistory))return false;
    seen.add(item.itemId);let active=null,last=item.requirement.revision;
    for(const entry of item.completionHistory){
      if(active||!completion(entry)||!validPin(entry.event)||entry.event.revision<=last||!text(entry.actor,500)||!Number.isFinite(Date.parse(entry.createdAt)))return false;
      last=entry.event.revision;
      if(entry.status==='recorded'&&entry.retraction===null)active=entry;
      else if(entry.status==='retracted'&&correction(entry.retraction)&&entry.retraction.event.revision>last)last=entry.retraction.event.revision;
      else return false;
    }
    if(!same(active,item.completion)||item.withdrawal!==null&&(!correction(item.withdrawal)||item.withdrawal.event.revision<=last))return false;
    const status=item.withdrawal?'withdrawn':active?'completed':'outstanding';if(item.status!==status)return false;
    counts[status]++;
  }
  return Object.entries(counts).every(([status,count])=>s[status+'Count']===count);
}
export function verifyCompletionSources(s,events){
  const relevant=events.filter(e=>Object.hasOwn(completionNames,e.action));
  if(!s)return !relevant.length;
  if(!validCompletionList(s))return false;
  const items=new Map();
  for(const e of relevant){
    if(!validCompletionEvent(e))return false;
    const d=e.data;
    if(e.action==='require_evidence_item'){
      if(items.has(d.itemId))return false;
      items.set(d.itemId,{...d,requirement:pin(e),completion:null,withdrawal:null,completionHistory:[]});continue;
    }
    const item=items.get(d.itemId);if(!item||item.withdrawal)return false;
    if(e.action==='record_completion_evidence'){
      if(item.completion||item.requirement.sha256!==d.requirementSha256)return false;
      item.completion={completedDate:d.completedDate,note:d.note,evidence:d.evidence,...stamp(e),status:'recorded',retraction:null};
      item.completionHistory.push(item.completion);continue;
    }
    const change={reason:d.reason,sourceReference:d.sourceReference,...stamp(e)};
    if(e.action==='retract_completion_evidence'){
      if(item.completion?.event.sha256!==d.completionSha256)return false;
      Object.assign(item.completion,{status:'retracted',retraction:change});item.completion=null;
    }else{
      if(item.requirement.sha256!==d.requirementSha256)return false;
      item.withdrawal=change;
    }
  }
  return items.size===s.items.length&&s.items.every(actual=>{
    const expected=items.get(actual.itemId);return expected&&Object.keys(expected).every(k=>same(expected[k],actual[k]));
  });
}
export function completionCommand(report,form,today){
  const {action}=form,item=report.completionChecklist.items.find(i=>i.itemId===form.itemId);
  if(!report.file||!report.canManageEvidence||!Object.hasOwn(completionNames,action))throw Error('Refresh this file to review current evidence access.');
  const head={action,expectedRevision:report.revision,expectedSha256:report.sha256};
  if(action==='require_evidence_item')return {...head,itemName:collectionText(form.itemName,200,'the required item'),requirementReference:collectionText(form.requirementReference,200,'the requirement source'),
    ownerName:form.ownerName.trim()?collectionText(form.ownerName,200,'the owner'):null};
  if(!item||item.status==='withdrawn'||form.requirementSha256!==item.requirement.sha256)throw Error('Select an active requirement from this file.');
  if(action==='record_completion_evidence'){
    if(item.status!=='outstanding')throw Error('Choose an outstanding evidence requirement.');
    if(form.completedDate&&(!validDueDate(form.completedDate)||form.completedDate>today))throw Error('Use a completion date through today or leave the date blank.');
    return {...head,itemId:item.itemId,requirementSha256:item.requirement.sha256,completedDate:form.completedDate||null,
      note:form.note.trim()?collectionText(form.note,500,'the evidence note'):null,evidence:collectionEvidence(form.evidence)};
  }
  const body={...head,itemId:item.itemId,reason:collectionText(form.reason,500,'the correction reason'),sourceReference:collectionText(form.sourceReference,200,'the correction source')};
  if(action==='withdraw_evidence_item')return {...body,requirementSha256:item.requirement.sha256};
  if(!item.completion||item.completion.event.sha256!==form.completionSha256)throw Error('Review the current proof before retracting it.');
  return {...body,completionSha256:item.completion.event.sha256};
}
