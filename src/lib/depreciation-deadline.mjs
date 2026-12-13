import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionText} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
import {submissionCalendarDate} from './supplement-submission.mjs';

const actions=['record_deadline','replace_deadline','withdraw_deadline'];
const text=(v,max)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v);
const pin=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const validPin=v=>v&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v.id)&&Number.isSafeInteger(v.revision)&&v.revision>1&&/^[a-f\d]{64}$/.test(v.sha256);
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
export const deadlineNames={record_deadline:'Deadline recorded',replace_deadline:'Deadline replaced',withdraw_deadline:'Deadline withdrawn'};
export function validDeadlineFacts(action,d,createdAt){
  if(!actions.includes(action)||!d||!Number.isFinite(Date.parse(createdAt))||!validDueDate(d.noticeDate)||d.noticeDate>submissionCalendarDate(createdAt,'America/Chicago')||
    !text(d.issuerName,200)||!text(d.sourceReference,200))return false;
  if(action==='withdraw_deadline'?d.deadlineDate!==null:!validDueDate(d.deadlineDate))return false;
  return action==='record_deadline'?d.reason===null&&d.previous===null:text(d.reason,500)&&validPin(d.previous);
}
export function validDeadlineState(state,events){
  if(!state)return !events?.some(e=>actions.includes(e.action));
  if(!Array.isArray(state.history))return false;
  let current=null,last=1;const expected=events?.filter(e=>actions.includes(e.action));
  if(expected&&expected.length!==state.history.length)return false;
  for(const [i,entry] of state.history.entries()){
    if(!entry||!validDeadlineFacts(entry.action,entry,entry.createdAt)||!validPin(entry.event)||entry.event.revision<=last||!text(entry.actor,500)||
      (entry.action==='record_deadline'?current!==null:!current||!same(entry.previous,current.event)))return false;
    if(expected){
      const e=expected[i],retained={...e.data,action:e.action,event:pin(e),actor:e.actor,createdAt:e.createdAt};
      if(!same(retained,entry))return false;
    }
    current=entry.action==='withdraw_deadline'?null:entry;last=entry.event.revision;
  }
  return same(current,state.current);
}
export function deadlineCommand(report,form,today){
  const {action,deadlineDate,noticeDate}=form,current=report.filingDeadline.current;
  if(!report.canManageDeadline||!report.file||!actions.includes(action)||(action==='record_deadline'?Boolean(current):!current||current.event.sha256!==form.deadlineSha256))
    throw Error('Refresh the filing deadline to review the current carrier notice.');
  if(!validDueDate(noticeDate)||noticeDate>today)throw Error('Enter the actual notice date through today.');
  if(action!=='withdraw_deadline'&&!validDueDate(deadlineDate))throw Error('Enter the filing deadline supplied by the carrier.');
  return {action,expectedRevision:report.revision,expectedSha256:report.sha256,noticeDate,issuerName:collectionText(form.issuerName,200,'the issuing carrier or desk'),
    sourceReference:collectionText(form.sourceReference,200,'the notice source reference'),...(action==='withdraw_deadline'?{}:{deadlineDate}),
    ...(current?{deadlineSha256:current.event.sha256,reason:collectionText(form.reason,500,'the reason for changing the deadline')}:{})};
}
