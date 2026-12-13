import {digest,eventPin,same,validPin} from './collection-applications.mjs';
import {collectionText} from './mortgage-endorsements.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';

const clean=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max;
const oneLine=(v,max)=>clean(v,max)&&!/\p{Cc}/u.test(v);
const paragraph=v=>clean(v,1000)&&!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(v);
export function validFollowupFacts(v,previous,disputedDate){
  return v&&oneLine(v.ownerName,200)&&paragraph(v.nextAction)&&paragraph(v.evidenceRequest)&&validDueDate(v.dueDate)&&v.dueDate>=disputedDate&&
    (previous?validPin(v.prior)&&same(v.prior,previous.event)&&oneLine(v.reason,500):v.prior===null&&v.reason===null);
}
export function validDisputeFollowups(d){
  const f=d.followups;if(!f)return true;
  if(!Array.isArray(f.items)||!f.items.length||!same(f.current,f.items.at(-1)))return false;
  let previous=null;
  for(const v of f.items){
    if(!validFollowupFacts(v,previous,d.disputedDate)||!validPin(v.event)||v.event.revision<=(previous?.event.revision??1)||
      !oneLine(v.actor,300)||!Number.isFinite(Date.parse(v.createdAt)))return false;
    previous=v;
  }
  return true;
}
export function validFollowupEvent(e,d){
  const entry=d.followups?.items?.find(v=>v.event.revision===e.revision);
  return entry&&same({...e.data,event:eventPin(e),actor:e.actor,createdAt:e.createdAt},entry);
}
export function followupCommand(detail,form){
  const d=detail.dispute;if(!detail.canAssignFollowup||d.status!=='open'||!digest(d.sha256))throw Error('Reopen an active dispute to assign its follow-up.');
  const prev=d.followups?.current;
  const data={ownerName:collectionText(form.ownerName,200,'the accountable person or desk'),nextAction:form.nextAction.replace(/\r\n/g,'\n').trim(),
    evidenceRequest:form.evidenceRequest.replace(/\r\n/g,'\n').trim(),dueDate:form.dueDate,reason:prev?collectionText(form.reason,500,'the follow-up revision reason'):null};
  if(!paragraph(data.nextAction)||!paragraph(data.evidenceRequest))throw Error('Enter the requested evidence and the next action in up to 1,000 characters each.');
  if(!validDueDate(data.dueDate)||data.dueDate<d.disputedDate)throw Error('Choose a follow-up due date on or after the dispute date.');
  if(prev&&['ownerName','nextAction','evidenceRequest','dueDate'].every(k=>data[k]===prev[k]))throw Error('Change the owner, requested evidence, next action or due date before revising.');
  return {action:'assign_followup',expectedRevision:d.revision,expectedSha256:d.sha256,...data};
}
