import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {checklistZone} from './mortgage-checklist.js';
import {sourceParagraph} from './mortgage-draws.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';
import {deficiencyCounts} from './depreciation-deficiencies.js';
import {fileConflict} from './depreciation-errors.js';

export const isDeficiencyReply=(action:string)=>['record_deficiency_reply','void_deficiency_reply','resolve_deficiency'].includes(action);
export function replySummary(file:V|null){
  const rows:V[]=file?.deficiencies?.items??[];
  return {awaitingReplyCount:rows.filter(d=>d.status==='open').length,awaitingCarrierCount:rows.filter(d=>d.status==='awaiting_carrier').length,
    resolvedCount:rows.filter(d=>d.status==='resolved').length};
}
function sentFields(p:V){return {replyDate:p.replyDate,replyText:p.replyText,recipientName:p.recipientName,deliveryReference:p.deliveryReference,evidence:p.evidence};}
export function replyInput(p:V):V{
  const head=['action','expectedRevision','expectedSha256','deficiencyId'],base={action:p.action,...headPin(p),deficiencyId:id(p.deficiencyId)};
  if(p.action==='record_deficiency_reply'){
    exact(p,[...head,'deficiencySha256','filingSha256','replyDate','replyText','recipientName','deliveryReference','evidence']);
    if(!sha(p.deficiencySha256)||!sha(p.filingSha256))return bad('Choose the original carrier request and its filed packet receipt.');
    return {...base,deficiencySha256:p.deficiencySha256,filingSha256:p.filingSha256,replyDate:sourceDay(p.replyDate),replyText:sourceParagraph(p.replyText,2000,'the actual reply'),
      recipientName:p.recipientName===null?null:wording(p.recipientName,200,'the receiving person or desk'),deliveryReference:wording(p.deliveryReference,200,'the delivery or carrier reference'),
      evidence:collectionEvidence(p.evidence)};
  }
  const resolving=p.action==='resolve_deficiency';
  exact(p,[...head,'replySha256','reason',...(resolving?['confirmationDate','evidence']:['sourceReference'])]);
  if(!sha(p.replySha256))return bad('Select the exact active reply.');
  return {...base,replySha256:p.replySha256,reason:wording(p.reason,500,'the reason for the correction or carrier confirmation'),
    ...(resolving?{confirmationDate:sourceDay(p.confirmationDate),evidence:collectionEvidence(p.evidence)}:{sourceReference:wording(p.sourceReference,200,'the correction source')})};
}
export function replyFacts(cmd:V,file:V|null,eventId:string,createdAt:string):V{
  const row=(file?.deficiencies?.items as V[]|undefined)?.find(i=>i.deficiencyId===cmd.deficiencyId);
  if(!row||!['open','awaiting_carrier'].includes(row.status))return fileConflict('Select an unresolved carrier request on this file.');
  const today=calendarDay(createdAt,checklistZone),latest=row.activeReply;
  if(cmd.action==='record_deficiency_reply'){
    if(row.event.sha256!==cmd.deficiencySha256||row.filing.sha256!==cmd.filingSha256)return fileConflict('Use the exact deficiency and the filing it addresses.');
    if(cmd.replyDate<row.noticeDate||cmd.replyDate>today||latest&&cmd.replyDate<latest.replyDate)return bad('Enter the actual reply date from the notice and preceding reply through today.');
    if((row.replies as V[]|undefined)?.some(v=>v.status==='recorded'&&payeeKey(v.deliveryReference)===payeeKey(cmd.deliveryReference)&&proposalHash(v.evidence)===proposalHash(cmd.evidence)))
      return fileConflict('This delivery reference and evidence already have an active reply.');
    return {replyId:eventId,deficiencyId:row.deficiencyId,deficiency:row.event,filingId:row.filingId,filing:row.filing,...sentFields(cmd)};
  }
  if(!latest||latest.event.sha256!==cmd.replySha256)return fileConflict('Select the latest active reply for this carrier request.');
  if(cmd.action==='void_deficiency_reply')return {deficiencyId:cmd.deficiencyId,replySha256:cmd.replySha256,reason:cmd.reason,sourceReference:cmd.sourceReference};
  if(cmd.confirmationDate<latest.replyDate||cmd.confirmationDate>today)return bad('Use the actual carrier confirmation date from the reply date through today.');
  return {deficiencyId:cmd.deficiencyId,reply:latest.event,confirmationDate:cmd.confirmationDate,reason:cmd.reason,evidence:cmd.evidence};
}
export function retainedReply(e:V){
  const d=e.data;let fields:V=d;
  if(e.action==='record_deficiency_reply')fields={deficiencyId:d.deficiencyId,deficiencySha256:d.deficiency.sha256,filingSha256:d.filing.sha256,...sentFields(d)};
  if(e.action==='resolve_deficiency')fields={deficiencyId:d.deficiencyId,replySha256:d.reply.sha256,confirmationDate:d.confirmationDate,reason:d.reason,evidence:d.evidence};
  return replyInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...fields});
}
export function projectReply(file:V,e:V){
  const d=e.data,stamp={event:{id:e.id,revision:e.revision,sha256:e.sha256},actor:e.actor,createdAt:e.createdAt};
  const items=(file.deficiencies.items as V[]).map(row=>{
    if(row.deficiencyId!==d.deficiencyId)return row;
    if(e.action==='resolve_deficiency')return {...row,status:'resolved',resolution:{reply:d.reply,confirmationDate:d.confirmationDate,reason:d.reason,evidence:d.evidence,...stamp}};
    const prior:V[]=row.replies??[],voided={reason:d.reason,sourceReference:d.sourceReference,...stamp};
    const replies=e.action==='record_deficiency_reply'?[...prior,{...d,...stamp,status:'recorded',voided:null}]:
      prior.map(v=>v.event.sha256===d.replySha256?{...v,status:'voided',voided}:v);
    const activeReply=replies.filter((v:V)=>v.status==='recorded').at(-1)??null;
    return {...row,replies,activeReply,resolution:null,status:activeReply?'awaiting_carrier':'open'};
  });
  return {...file,deficiencies:deficiencyCounts(items)};
}
