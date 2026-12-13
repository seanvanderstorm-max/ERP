import {allocationKey,validAllocationEvent} from './carrier-line-allocations.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';

export const nextActionNames={
  prepare_new_edition:'Prepare a new edition',independent_review:'Get an independent review',revise_returned_edition:'Revise the returned edition',
  record_external_submission:'Record the outside submission',on_hold_withdrawn:'Hold while withdrawn',reply_to_carrier:'Reply to carrier requests',
  review_determination:'Review the carrier determination',await_carrier_response:'Await a carrier response'
};
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const cents=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
const timestamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const pin=e=>e&&id(e.id)&&hash(e.sha256)&&Number.isSafeInteger(e.revision)&&e.revision>0;
const series=rows=>Array.isArray(rows)&&rows.every((e,i)=>pin(e)&&e.revision===i+1)&&new Set(rows.map(e=>e.id)).size===rows.length;
const text=v=>typeof v==='string'&&Boolean(v.trim());

function validAllocationHistory(history,submission,determination){
  if(!series(history)||!history.length||!Array.isArray(history[0].lines))return false;
  const candidates=[];
  const seen=new Set();
  let face=0n;
  for(const line of history[0].lines){
    if(!line||!cents(line.sourceCents)||!(line.linkId===null&&line.code===null||id(line.linkId)&&text(line.code)))return false;
    const key=allocationKey(line);
    if(seen.has(key))return false;
    seen.add(key);
    candidates.push({linkId:line.linkId,code:line.code,requestedCents:line.sourceCents});
    face+=BigInt(line.sourceCents);
  }
  const report={determination:{...determination,requestedCents:submission.requestedCents},candidates,
    coverageStatus:face>BigInt(submission.requestedCents)?'over_requested':'balanced'};
  return history.every((event,i)=>event.submissionId===submission.id&&event.editionId===submission.editionId&&
    event.editionSha256===submission.editionSha256&&event.previousSha256===(i?history[i-1].sha256:null)&&validAllocationEvent(event,report));
}

function validSubmission(s,edition){
  if(!edition||edition.sha256!==s.editionSha256||edition.revision!==s.editionRevision||edition.review?.decision!=='approve'||
    edition.review.id!==s.reviewId||edition.review.sha256!==s.reviewSha256||!day(s.submittedDate)||!text(s.timeZone)||!text(s.submissionReference)||
    !text(s.sourceReference)||!text(s.recipient)||!['email','carrier_portal','postal_mail','in_person','other'].includes(s.channel)||!cents(s.requestedCents)||
    !series(s.lifecycle)||!series(s.correspondence)||!series(s.determinations)||!Array.isArray(s.openRequests))return false;
  let status='active';
  for(const event of s.lifecycle){
    if(!day(event.observedDate)||event.observedDate<s.submittedDate||!text(event.reason)||!text(event.sourceReference))return false;
    const next=event.action==='withdraw'&&status==='active'?'withdrawn':
      ['reinstate','correct_withdrawal'].includes(event.action)&&status==='withdrawn'?'active':null;
    if(!next||event.status!==next)return false;
    status=next;
  }
  if(s.status!==status)return false;
  const open=new Map();
  for(const event of s.correspondence){
    if(!day(event.observedDate)||event.observedDate<s.submittedDate||!text(event.sourceReference)||!text(event.note))return false;
    if(event.kind==='information_request'){
      if(event.requestId!==null||event.dueDate!==null&&(!day(event.dueDate)||event.dueDate<event.observedDate))return false;
      open.set(event.id,event);
    }else if(event.kind==='reply'){
      if(event.dueDate!==null||!open.delete(event.requestId))return false;
    }else if(event.kind!=='acknowledgment'||event.requestId!==null||event.dueDate!==null)return false;
  }
  if(open.size!==s.openRequests.length)return false;
  let last='';
  for(const request of s.openRequests){
    const match=open.get(request?.id);
    if(!match||!['revision','sha256','observedDate','dueDate','sourceReference','note'].every(k=>request[k]===match[k]))return false;
    const order=(request.dueDate??'9999-99-99')+request.id;
    if(order<=last)return false;
    last=order;open.delete(request.id);
  }
  for(const d of s.determinations){
    if(!cents(d.approvedCents)||!day(d.determinationDate)||d.determinationDate<s.submittedDate||!text(d.sourceReference))return false;
    if(Object.hasOwn(d,'lineAllocationHistory')&&!validAllocationHistory(d.lineAllocationHistory,s,d))return false;
    if(d.decision==='full_approval'){if(d.approvedCents!==s.requestedCents)return false;}
    else if(d.decision==='partial_approval'){if(d.approvedCents==='0'||BigInt(d.approvedCents)>=BigInt(s.requestedCents))return false;}
    else if(d.decision!=='denial'||d.approvedCents!=='0')return false;
  }
  const current=s.determinations.at(-1);
  if(current?!s.latestDetermination||canonicalReportJson(current)!==canonicalReportJson(s.latestDetermination)||s.approvedCents!==current.approvedCents:
    s.latestDetermination!==null||s.approvedCents!==null)return false;
  return s.nextAction===(status==='withdrawn'?'on_hold_withdrawn':s.openRequests.length?'reply_to_carrier':current?'review_determination':'await_carrier_response');
}
export function validSupplementWorkflow(workflow){
  if(!workflow||!hash(workflow.currentSourceSha256)||!series(workflow.editions)||!workflow.editions.length||!series(workflow.submissions))return false;
  const editions=new Map(),submissions=new Map();
  for(const e of workflow.editions){
    if(!hash(e.sourceSha256)||!timestamp(e.createdAt)||e.sourceChanged!==(e.sourceSha256!==workflow.currentSourceSha256)||
      e.review!==null&&(!pin(e.review)||!['return','approve'].includes(e.review.decision)||!timestamp(e.review.createdAt)))return false;
    editions.set(e.id,e);
  }
  for(const s of workflow.submissions){
    if(submissions.has(s.editionId)||!validSubmission(s,editions.get(s.editionId)))return false;
    submissions.set(s.editionId,s);
  }
  const last=workflow.editions.at(-1),submitted=submissions.get(last.id);
  const next=last.sourceChanged?'prepare_new_edition':!last.review?'independent_review':last.review.decision==='return'?'revise_returned_edition':
    submitted?submitted.nextAction:'record_external_submission';
  return workflow.nextAction===next;
}
