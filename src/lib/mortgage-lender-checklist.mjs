import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionEvidence,collectionText,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
import {applyRetainedIssue,validItemIssues} from './mortgage-document-issues.mjs';
const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const pin=p=>p&&id(p.id)&&Number.isSafeInteger(p.revision)&&p.revision>0&&sha(p.sha256);
const text=v=>typeof v==='string'&&Boolean(v.trim())&&!/\p{Cc}/u.test(v);
const optionalDate=v=>v===null||validDueDate(v);
const actor=v=>v&&text(v.actor)&&Number.isFinite(Date.parse(v.createdAt))&&pin(v.event);
const dateOrNull=v=>v?validDueDate(v)?v:undefined:null;
const eventPin=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
export function validChecklistChange(e){
  const d=e?.data;
  if(!id(d?.itemId))return false;
  if(e.action==='request_document')return d.itemId===e.id&&text(d.documentName)&&text(d.ownerName)&&text(d.sourceReference)&&
    optionalDate(d.requestedDate)&&optionalDate(d.dueDate)&&(!d.requestedDate||!d.dueDate||d.dueDate>=d.requestedDate);
  if(!sha(d.requestSha256))return false;
  if(e.action==='revise_document_request')return text(d.ownerName)&&text(d.reason)&&text(d.sourceReference)&&optionalDate(d.dueDate);
  return e.action==='complete_document'&&validDueDate(d.completedDate)&&validCollectionEvidence(d.evidence);
}
export function validLenderChecklist(s){
  if(!s||!Array.isArray(s.items)||s.timeZone!=='America/Chicago'||!validDueDate(s.asOfDate))return false;
  let open=0,complete=0,overdue=0;const seen=new Set();
  for(const r of s.items){
    if(!r||!id(r.itemId)||seen.has(r.itemId)||![r.documentName,r.ownerName,r.sourceReference].every(text)||!optionalDate(r.requestedDate)||!optionalDate(r.dueDate)||
      r.requestedDate&&r.dueDate&&r.dueDate<r.requestedDate||!pin(r.originalRequest)||r.originalRequest.id!==r.itemId||!pin(r.request)||
      r.request.revision<r.originalRequest.revision||!validItemIssues(r)||r.overdue!==Boolean(['outstanding','needs_correction'].includes(r.status)&&r.dueDate&&r.dueDate<s.asOfDate))return false;
    seen.add(r.itemId);
    if(r.latestRevision===null){if(canonicalReportJson(r.originalRequest)!==canonicalReportJson(r.request))return false;}
    else if(!actor(r.latestRevision)||!text(r.latestRevision.reason)||!text(r.latestRevision.sourceReference)||canonicalReportJson(r.latestRevision.event)!==canonicalReportJson(r.request))return false;
    if(['outstanding','needs_correction'].includes(r.status)&&r.completion===null){open++;if(r.overdue)overdue++;continue;}
    if(r.status!=='completed'||!actor(r.completion)||r.completion.event.revision<=r.request.revision||!validDueDate(r.completion.completedDate)||
      r.requestedDate&&r.completion.completedDate<r.requestedDate||!validCollectionEvidence(r.completion.evidence))return false;
    complete++;
  }
  return s.openCount===open&&s.completedCount===complete&&s.overdueCount===overdue;
}
export function checklistCommand(report,form,item=null){
  if(!report.canManageChecklist||!report.case)throw Error('Reopen the mortgage case to review checklist access.');
  const today=report.documentChecklist.asOfDate,head={expectedRevision:report.revision,expectedSha256:report.sha256};
  if(item&&item.status!=='outstanding')throw Error('Choose an outstanding document request.');
  if(form.action==='complete_document'){
    if(!item||!validDueDate(form.completedDate)||form.completedDate>today||item.requestedDate&&form.completedDate<item.requestedDate)throw Error('Use the actual receipt date from the request date through today.');
    return {...head,action:form.action,itemId:item.itemId,requestSha256:item.request.sha256,completedDate:form.completedDate,evidence:collectionEvidence(form.evidence)};
  }
  const ownerName=collectionText(form.ownerName,200,'the responsible person or desk'),sourceReference=collectionText(form.sourceReference,200,'the lender instruction source');
  const requested=item?.requestedDate??dateOrNull(form.requestedDate),due=dateOrNull(form.dueDate);
  if(requested===undefined||requested>today||due===undefined||requested&&due&&due<requested)throw Error('Use a valid request date through today and a due date on or after the stated request.');
  if(form.action==='revise_document_request'&&item)return {...head,action:form.action,itemId:item.itemId,requestSha256:item.request.sha256,
    ownerName,dueDate:due,sourceReference,reason:collectionText(form.reason,500,'the revision reason')};
  return {...head,action:'request_document',documentName:collectionText(form.documentName,200,'the requested document'),ownerName,requestedDate:requested,dueDate:due,sourceReference};
}
export function verifyChecklistSource(s,events){
  const rows=new Map(),packets=new Map();
  for(const e of events){
    if(e.action==='deliver_packet')packets.set(e.id,{event:e,status:'recorded'});
    if(e.action==='void_packet_observation'){const p=packets.get(e.data.packetId);if(!p)return false;p.status='voided';}
    if(['report_document_issue','correct_lender_document'].includes(e.action)){
      const row=rows.get(e.data.itemId);if(!row||!applyRetainedIssue(row,e,packets))return false;continue;
    }
    if(!['request_document','revise_document_request','complete_document'].includes(e.action))continue;
    const d=e.data,id=d.itemId,p=eventPin(e),actorFields={event:p,createdAt:e.createdAt,actor:e.actor};
    if(e.action==='request_document'){if(rows.has(id))return false;
      rows.set(id,{...d,request:p,originalRequest:p,status:'outstanding',latestRevision:null,completion:null});continue;}
    const row=rows.get(id);if(!row||row.status!=='outstanding'||row.request.sha256!==d.requestSha256)return false;
    if(e.action==='revise_document_request'){Object.assign(row,{ownerName:d.ownerName,dueDate:d.dueDate,request:p,
      latestRevision:{...actorFields,reason:d.reason,sourceReference:d.sourceReference}});}
    else Object.assign(row,{status:'completed',completion:{...actorFields,completedDate:d.completedDate,evidence:d.evidence}});
  }
  if(!s)return rows.size===0;
  if(!validLenderChecklist(s)||rows.size!==s.items.length)return false;
  return s.items.every(item=>{const original=rows.get(item.itemId);return original&&Object.keys(original).every(k=>canonicalReportJson(original[k])===canonicalReportJson(item[k]));});
}
