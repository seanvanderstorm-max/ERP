import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionText,collectionEvidence,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
import {submissionCalendarDate} from './supplement-submission.mjs';

export const replyNames={record_deficiency_reply:'Deficiency reply recorded',void_deficiency_reply:'Deficiency reply voided',resolve_deficiency:'Carrier confirmation recorded'};
const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const hash=v=>typeof v==='string'&&/^[a-f\d]{64}$/.test(v);
const pin=e=>e&&id(e.id)&&Number.isSafeInteger(e.revision)&&e.revision>0&&hash(e.sha256);
const short=(v,max)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v);
const paragraph=v=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=2000&&!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(v);
const eventPin=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const stamp=e=>({event:eventPin(e),actor:e.actor,createdAt:e.createdAt});
const audit=v=>v&&pin(v.event)&&typeof v.actor==='string'&&v.actor.trim()&&Number.isFinite(Date.parse(v.createdAt));
const actual=(date,at)=>validDueDate(date)&&Number.isFinite(Date.parse(at))&&date<=submissionCalendarDate(at,'America/Chicago');
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
function observed(d,at){return id(d.replyId)&&pin(d.deficiency)&&d.deficiency.id===d.deficiencyId&&pin(d.filing)&&d.filing.id===d.filingId&&
  actual(d.replyDate,at)&&paragraph(d.replyText)&&(d.recipientName===null||short(d.recipientName,200))&&short(d.deliveryReference,200)&&validCollectionEvidence(d.evidence);}
export function validReplyEvent(e){
  const d=e?.data;if(!d||!id(d.deficiencyId))return false;
  if(e.action==='record_deficiency_reply')return observed(d,e.createdAt)&&e.id===d.replyId;
  if(!short(d.reason,500))return false;
  return e.action==='resolve_deficiency'?pin(d.reply)&&actual(d.confirmationDate,e.createdAt)&&validCollectionEvidence(d.evidence):e.action==='void_deficiency_reply'&&hash(d.replySha256)&&short(d.sourceReference,200);
}
export function validReplyState(row){
  const items=row.replies??[];if(!Array.isArray(items))return false;
  let active=null,prev=row.event.revision;
  for(const r of items){
    if(!audit(r)||!observed(r,r.createdAt)||r.event.revision<=prev||r.replyId!==r.event.id||r.replyDate<row.noticeDate||!same(r.deficiency,row.event)||!same(r.filing,row.filing))return false;
    prev=r.event.revision;
    if(r.status==='recorded'&&r.voided===null)active=r;
    else if(r.status!=='voided'||!audit(r.voided)||r.voided.event.revision<=prev||!short(r.voided.reason,500)||!short(r.voided.sourceReference,200))return false;
  }
  if(!same(active,row.activeReply??null))return false;
  const resolved=row.resolution??null;
  if(resolved&&(!active||!audit(resolved)||resolved.event.revision<=active.event.revision||!same(resolved.reply,active.event)||
    !actual(resolved.confirmationDate,resolved.createdAt)||resolved.confirmationDate<active.replyDate||!short(resolved.reason,500)||!validCollectionEvidence(resolved.evidence)))return false;
  return row.status==='withdrawn'?!resolved:row.status==='voided'?!active&&!resolved:row.status===(resolved?'resolved':active?'awaiting_carrier':'open');
}
export function applyRetainedReply(row,e){
  if(!row||row.closure||row.resolution||!validReplyEvent(e))return false;
  const d=e.data,history=row.replies??[],active=row.activeReply??null;
  if(e.action==='record_deficiency_reply'){
    if(!same(row.event,d.deficiency)||!same(row.filing,d.filing)||d.replyDate<(active?.replyDate??row.noticeDate))return false;
    const reply={...d,...stamp(e),status:'recorded',voided:null};
    row.replies=[...history,reply];row.activeReply=reply;row.status='awaiting_carrier';return true;
  }
  if(!active)return false;
  if(e.action==='void_deficiency_reply'){
    if(d.replySha256!==active.event.sha256)return false;
    row.replies=history.map(r=>r.replyId===active.replyId?{...r,status:'voided',voided:{reason:d.reason,sourceReference:d.sourceReference,...stamp(e)}}:r);
    row.activeReply=row.replies.filter(r=>r.status==='recorded').at(-1)??null;row.status=row.activeReply?'awaiting_carrier':'open';
  }else{
    if(!same(d.reply,active.event))return false;
    row.resolution={reply:d.reply,confirmationDate:d.confirmationDate,reason:d.reason,evidence:d.evidence,...stamp(e)};row.status='resolved';
  }
  return true;
}
export function replyCommand(report,row,form,today){
  if(!report.canManageDeficiencies||!['open','awaiting_carrier'].includes(row.status)||row.event.sha256!==form.deficiencySha256)throw Error('Review the open deficiency and its original notice.');
  const head={action:form.action,expectedRevision:report.revision,expectedSha256:report.sha256,deficiencyId:row.deficiencyId};
  if(form.action==='record_deficiency_reply'){
    const replyText=form.replyText.replace(/\r\n/g,'\n').trim();
    if(!paragraph(replyText)||!validDueDate(form.replyDate)||form.replyDate<(row.activeReply?.replyDate??row.noticeDate)||form.replyDate>today)throw Error('Enter the actual reply wording and date, from the most recent reply or original notice through today.');
    return {...head,deficiencySha256:row.event.sha256,filingSha256:row.filing.sha256,replyDate:form.replyDate,replyText,recipientName:form.recipientName.trim()?collectionText(form.recipientName,200,'the reply recipient'):null,
      deliveryReference:collectionText(form.deliveryReference,200,'the delivery reference'),evidence:collectionEvidence(form.evidence)};
  }
  const reply=row.activeReply;if(!reply||reply.event.sha256!==form.replySha256)throw Error('Select the current reply to this carrier deficiency.');
  const body={...head,replySha256:reply.event.sha256,reason:collectionText(form.reason,500,'the source-supported reason')};
  if(form.action==='void_deficiency_reply')return {...body,sourceReference:collectionText(form.sourceReference,200,'the correction source')};
  if(form.action!=='resolve_deficiency'||!validDueDate(form.confirmationDate)||form.confirmationDate<reply.replyDate||form.confirmationDate>today)throw Error('Enter the carrier’s actual confirmation date from the reply through today.');
  return {...body,confirmationDate:form.confirmationDate,evidence:collectionEvidence(form.evidence)};
}
