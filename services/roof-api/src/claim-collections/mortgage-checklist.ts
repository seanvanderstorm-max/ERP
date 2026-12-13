import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {caseConflict} from './mortgage-errors.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';

export const checklistZone='America/Chicago';
const officeDay=(time:string)=>calendarDay(time,checklistZone);
const optionalDay=(v:unknown)=>v===null?null:sourceDay(v);
export const isChecklistAction=(action:string)=>['request_document','revise_document_request','complete_document'].includes(action);
export function checklistInput(p:V):V{
  const base=['action','expectedRevision','expectedSha256'];
  if(p.action==='request_document'){
    exact(p,[...base,'documentName','ownerName','requestedDate','dueDate','sourceReference']);
    return {action:p.action,...headPin(p),documentName:wording(p.documentName,200,'the requested document name'),ownerName:wording(p.ownerName,200,'the responsible person or desk'),
      requestedDate:optionalDay(p.requestedDate),dueDate:optionalDay(p.dueDate),sourceReference:wording(p.sourceReference,200,'the lender request source')};
  }
  const revising=p.action==='revise_document_request';
  exact(p,[...base,'itemId','requestSha256',...(revising?['ownerName','dueDate','reason','sourceReference']:['completedDate','evidence'])]);
  if(!sha(p.requestSha256))return bad('Select the exact lender document request.');
  const fields=revising?{ownerName:wording(p.ownerName,200,'the responsible person or desk'),dueDate:optionalDay(p.dueDate),reason:wording(p.reason,500,'the reason for revising the document request'),
    sourceReference:wording(p.sourceReference,200,'the revised instruction source')}:{completedDate:sourceDay(p.completedDate),evidence:collectionEvidence(p.evidence)};
  return {action:p.action,...headPin(p),itemId:id(p.itemId),requestSha256:p.requestSha256,...fields};
}
export function checklistFacts(cmd:V,record:V|null,eventId:string,createdAt:string):V{
  if(!record)return caseConflict('Open the mortgage collection case before updating lender documents.');
  const today=officeDay(createdAt),items:V[]=record.documentChecklist?.items??[];
  if(cmd.action==='request_document'){
    if(cmd.requestedDate!==null&&(cmd.requestedDate>today||cmd.dueDate!==null&&cmd.dueDate<cmd.requestedDate))return bad('The actual request date must be through today and on or before its due date.');
    if(items.some(v=>v.status!=='completed'&&payeeKey(v.documentName)===payeeKey(cmd.documentName)&&payeeKey(v.ownerName)===payeeKey(cmd.ownerName)&&
        payeeKey(v.sourceReference)===payeeKey(cmd.sourceReference)))return caseConflict('This instruction already has an outstanding request for the same document and owner.');
    return {itemId:eventId,documentName:cmd.documentName,ownerName:cmd.ownerName,requestedDate:cmd.requestedDate,dueDate:cmd.dueDate,sourceReference:cmd.sourceReference};
  }
  const item=items.find(v=>v.itemId===cmd.itemId);
  if(!item||item.status!=='outstanding'||item.request.sha256!==cmd.requestSha256)return caseConflict('Select the current outstanding document request on this check.');
  if(cmd.action==='revise_document_request'){
    if(cmd.dueDate!==null&&item.requestedDate!==null&&cmd.dueDate<item.requestedDate)return bad('A due date cannot precede the original request date.');
    if(cmd.dueDate===item.dueDate&&cmd.ownerName===item.ownerName)return caseConflict('Change the owner or due date to revise this request.');
    return {itemId:cmd.itemId,requestSha256:cmd.requestSha256,ownerName:cmd.ownerName,dueDate:cmd.dueDate,reason:cmd.reason,sourceReference:cmd.sourceReference};
  }
  if(cmd.completedDate>today||item.requestedDate!==null&&cmd.completedDate<item.requestedDate)return bad('Record actual completion from the request date through today.');
  return {itemId:cmd.itemId,requestSha256:cmd.requestSha256,completedDate:cmd.completedDate,evidence:cmd.evidence};
}
export function retainedChecklistCommand(e:V){
  const fields={...e.data};if(e.action==='request_document')delete fields.itemId;
  return checklistInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...fields});
}
export function projectChecklist(record:V,e:V){
  const prior:V[]=record.documentChecklist?.items??[],d=e.data,event={id:e.id,revision:e.revision,sha256:e.sha256};let items:V[];
  if(e.action==='request_document')items=[...prior,{...d,status:'outstanding',request:event,originalRequest:event,latestRevision:null,completion:null}];
  else items=prior.map(item=>{
    if(item.itemId!==d.itemId)return item;
    if(e.action==='revise_document_request')return {...item,request:event,ownerName:d.ownerName,dueDate:d.dueDate,latestRevision:{
      reason:d.reason,sourceReference:d.sourceReference,actor:e.actor,createdAt:e.createdAt,event}};
    return {...item,status:'completed',completion:{completedDate:d.completedDate,evidence:d.evidence,actor:e.actor,createdAt:e.createdAt,event}};
  });
  return {...record,documentChecklist:{items}};
}
export function checklistView(record:V|null,clock:string){
  const asOfDate=officeDay(clock);
  const items:V[]=(record?.documentChecklist?.items??[]).map((item:V)=>({...item,overdue:item.status!=='completed'&&item.dueDate!==null&&item.dueDate<asOfDate}));
  const openCount=items.filter(v=>v.status!=='completed').length;
  return {asOfDate,timeZone:checklistZone,items,openCount,completedCount:items.length-openCount,overdueCount:items.filter(v=>v.overdue).length};
}
