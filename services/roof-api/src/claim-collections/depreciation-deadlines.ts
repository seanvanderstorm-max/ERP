import {bad,headPin,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {checklistZone} from './mortgage-checklist.js';
import {sourceDay} from './mortgage-endorsements.js';
import {fileConflict} from './depreciation-errors.js';

export const isDeadline=(action:string)=>['record_deadline','replace_deadline','withdraw_deadline'].includes(action);
export const emptyDeadline=()=>({current:null,history:[] as V[]});
export function deadlineInput(p:V):V{
  const first=p.action==='record_deadline',withdraw=p.action==='withdraw_deadline';
  exact(p,['action','expectedRevision','expectedSha256','issuerName','noticeDate','sourceReference',...(withdraw?[]:['deadlineDate']),...(first?[]:['deadlineSha256','reason'])]);
  if(!first&&!sha(p.deadlineSha256))return bad('Select the exact deadline notice to update.');
  return {action:p.action,...headPin(p),issuerName:wording(p.issuerName,200,'the carrier or issuing desk'),noticeDate:sourceDay(p.noticeDate),
    sourceReference:wording(p.sourceReference,200,'the carrier notice reference'),...(withdraw?{}:{deadlineDate:sourceDay(p.deadlineDate)}),
    ...(first?{}:{deadlineSha256:p.deadlineSha256,reason:wording(p.reason,500,'the reason for changing this deadline')})};
}
export function deadlineFacts(cmd:V,file:V|null,createdAt:string):V{
  if(!file)return fileConflict('Open the depreciation file before recording its carrier filing deadline.');
  const active=file.filingDeadline?.current;
  if(cmd.action==='record_deadline'?!!active:!active||active.event.sha256!==cmd.deadlineSha256)return fileConflict('Review the current filing deadline before recording this carrier notice.');
  if(cmd.noticeDate>calendarDay(createdAt,checklistZone))return bad('Enter the actual date of the carrier’s notice through today.');
  if(cmd.action==='replace_deadline'&&['deadlineDate','noticeDate','issuerName','sourceReference'].every(k=>active[k]===cmd[k]))return fileConflict('Enter the revised deadline or its new dated carrier source.');
  return {deadlineDate:cmd.deadlineDate??null,noticeDate:cmd.noticeDate,issuerName:cmd.issuerName,sourceReference:cmd.sourceReference,
    reason:cmd.reason??null,previous:active?.event??null};
}
export function retainedDeadlineCommand(e:V){
  const d=e.data;return deadlineInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,noticeDate:d.noticeDate,issuerName:d.issuerName,
    sourceReference:d.sourceReference,...(e.action==='withdraw_deadline'?{}:{deadlineDate:d.deadlineDate}),...(e.action==='record_deadline'?{}:{deadlineSha256:d.previous.sha256,reason:d.reason})});
}
export function projectDeadline(file:V,e:V){
  const entry={action:e.action,...e.data,event:{id:e.id,revision:e.revision,sha256:e.sha256},actor:e.actor,createdAt:e.createdAt};
  return {...file,filingDeadline:{current:e.action==='withdraw_deadline'?null:entry,history:[...(file.filingDeadline?.history??[]),entry]}};
}
