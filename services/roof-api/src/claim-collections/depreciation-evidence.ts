import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {checklistZone} from './mortgage-checklist.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';
import {fileConflict} from './depreciation-errors.js';

const actions=['require_evidence_item','record_completion_evidence','retract_completion_evidence','withdraw_evidence_item'];
export const isFileEvidence=(action:string)=>actions.includes(action);
export const emptyEvidenceList=()=>({items:[] as V[],outstandingCount:0,completedCount:0,withdrawnCount:0});
export function evidenceItemInput(p:V):V{
  const common=['action','expectedRevision','expectedSha256'],base={action:p.action,...headPin(p)};
  if(p.action==='require_evidence_item'){
    exact(p,[...common,'itemName','requirementReference','ownerName']);
    return {...base,itemName:wording(p.itemName,200,'the required completion item'),requirementReference:wording(p.requirementReference,200,'the requirement source'),
      ownerName:p.ownerName===null?null:wording(p.ownerName,200,'the responsible person or desk')};
  }
  const completing=p.action==='record_completion_evidence',receipt=p.action==='retract_completion_evidence'?'completionSha256':'requirementSha256';
  exact(p,[...common,'itemId',receipt,...(completing?['completedDate','note','evidence']:['reason','sourceReference'])]);
  if(!sha(p[receipt]))return bad('Select the precise requirement or recorded evidence being changed.');
  const facts=completing?{completedDate:p.completedDate===null?null:sourceDay(p.completedDate),note:p.note===null?null:wording(p.note,500,'the completion note'),
    evidence:collectionEvidence(p.evidence)}:{reason:wording(p.reason,500,'the reason for the correction or withdrawal'),sourceReference:wording(p.sourceReference,200,'the source of the correction or withdrawal')};
  return {...base,itemId:id(p.itemId),[receipt]:p[receipt],...facts};
}
export function evidenceItemFacts(cmd:V,file:V|null,eventId:string,createdAt:string):V{
  if(!file)return fileConflict('Open the depreciation file before recording its completion evidence.');
  const items:V[]=file.completionChecklist?.items??[];
  if(cmd.action==='require_evidence_item'){
    if(items.some(i=>i.status!=='withdrawn'&&payeeKey(i.itemName)===payeeKey(cmd.itemName)&&payeeKey(i.requirementReference)===payeeKey(cmd.requirementReference)))
      return fileConflict('This item from this source is already listed. Select its existing requirement.');
    return {itemId:eventId,itemName:cmd.itemName,requirementReference:cmd.requirementReference,ownerName:cmd.ownerName};
  }
  const item=items.find(i=>i.itemId===cmd.itemId);
  if(!item||item.status==='withdrawn')return fileConflict('Select an active requirement on this depreciation file.');
  if(cmd.action==='retract_completion_evidence'){
    if(item.completion?.event.sha256!==cmd.completionSha256)return fileConflict('Select this item’s current recorded evidence before retracting it.');
    return {itemId:cmd.itemId,completionSha256:cmd.completionSha256,reason:cmd.reason,sourceReference:cmd.sourceReference};
  }
  if(item.requirement.sha256!==cmd.requirementSha256)return fileConflict('The selected requirement does not match its recorded source.');
  if(cmd.action==='withdraw_evidence_item')return {itemId:cmd.itemId,requirementSha256:cmd.requirementSha256,reason:cmd.reason,sourceReference:cmd.sourceReference};
  if(item.status!=='outstanding')return fileConflict('This item already has evidence. Review it before recording a correction.');
  if(cmd.completedDate!==null&&cmd.completedDate>calendarDay(createdAt,checklistZone))return bad('Enter the actual completion date through today or leave it unknown.');
  return {itemId:cmd.itemId,requirementSha256:cmd.requirementSha256,completedDate:cmd.completedDate,note:cmd.note,evidence:cmd.evidence};
}
export function retainedEvidenceItem(e:V){
  const fields={...e.data};if(e.action==='require_evidence_item')delete fields.itemId;
  return evidenceItemInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...fields});
}
export function projectEvidenceItem(file:V,e:V){
  const prior:V[]=file.completionChecklist?.items??[],d=e.data,event={id:e.id,revision:e.revision,sha256:e.sha256},stamp={event,actor:e.actor,createdAt:e.createdAt};
  const change={reason:d.reason,sourceReference:d.sourceReference,...stamp};let items:V[];
  if(e.action==='require_evidence_item')items=[...prior,{...d,requirement:event,status:'outstanding',completion:null,completionHistory:[],withdrawal:null}];
  else items=prior.map(item=>{
    if(item.itemId!==d.itemId)return item;
    if(e.action==='withdraw_evidence_item')return {...item,status:'withdrawn',withdrawal:change};
    if(e.action==='retract_completion_evidence')return {...item,status:'outstanding',completion:null,
      completionHistory:item.completionHistory.map((v:V)=>v.event.sha256===d.completionSha256?{...v,status:'retracted',retraction:change}:v)};
    const completion={completedDate:d.completedDate,note:d.note,evidence:d.evidence,...stamp,status:'recorded',retraction:null};
    return {...item,status:'completed',completion,completionHistory:[...item.completionHistory,completion]};
  });
  const outstandingCount=items.filter(i=>i.status==='outstanding').length,completedCount=items.filter(i=>i.status==='completed').length;
  return {...file,completionChecklist:{items,outstandingCount,completedCount,withdrawnCount:items.length-outstandingCount-completedCount}};
}
