import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionText,collectionEvidence,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
import {submissionCalendarDate} from './supplement-submission.mjs';
import {dollarsToCents} from './supplement-format.mjs';
import {replyNames,applyRetainedReply,validReplyState} from './depreciation-replies.mjs';

const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const sha=v=>typeof v==='string'&&/^[a-f\d]{64}$/.test(v);
const pos=v=>Number.isSafeInteger(v)&&v>0;
const pin=v=>v&&id(v.id)&&sha(v.sha256)&&pos(v.revision);
const text=(v,max)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v);
const paragraph=v=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=2000&&!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(v);
const money=v=>v===null||typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const eventPin=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const stamp=e=>({event:eventPin(e),actor:e.actor,createdAt:e.createdAt});
const stamped=e=>e&&pin(e.event)&&typeof e.actor==='string'&&e.actor.trim()&&Number.isFinite(Date.parse(e.createdAt));
export const deficiencyNames={record_deficiency:'Carrier deficiency recorded',withdraw_deficiency:'Carrier deficiency withdrawn',void_deficiency:'Deficiency entry voided'};
function original(d,createdAt){
  return id(d.deficiencyId)&&id(d.filingId)&&pin(d.filing)&&d.filing.id===d.filingId&&pos(d.packetVersion)&&text(d.itemName,200)&&paragraph(d.requestText)&&
    text(d.carrierReference,200)&&validDueDate(d.noticeDate)&&d.noticeDate<=submissionCalendarDate(createdAt,'America/Chicago')&&
    (d.dueDate===null||validDueDate(d.dueDate))&&money(d.amountCents)&&validCollectionEvidence(d.evidence);
}
export function validDeficiencyEvent(e){
  const d=e?.data;if(!d||!Number.isFinite(Date.parse(e.createdAt)))return false;
  if(e.action==='record_deficiency')return original(d,e.createdAt)&&d.deficiencyId===e.id;
  if(!id(d.deficiencyId)||!sha(d.deficiencySha256)||!text(d.reason,500))return false;
  return e.action==='withdraw_deficiency'?validDueDate(d.withdrawnDate)&&d.withdrawnDate<=submissionCalendarDate(e.createdAt,'America/Chicago')&&validCollectionEvidence(d.evidence):
    e.action==='void_deficiency'&&text(d.sourceReference,200);
}
export function validDeficiencies(s,filings){
  if(!Array.isArray(s?.items))return false;
  const seen=new Set(),counts={open:0,withdrawn:0,voided:0,resolved:0,awaiting_carrier:0},byId=new Map((filings?.items??[]).map(f=>[f.filingId,f]));
  for(const row of s.items){
    if(!stamped(row)||!original(row,row.createdAt)||row.event.id!==row.deficiencyId||seen.has(row.deficiencyId)||!Object.hasOwn(counts,row.status))return false;
    const f=byId.get(row.filingId);
    if(!f||row.packetVersion!==f.packetVersion||!same(f.event,row.filing)||row.event.revision<=f.event.revision||row.noticeDate<f.filedDate||f.status==='voided'&&row.status!=='voided')return false;
    seen.add(row.deficiencyId);counts[row.status]++;const c=row.closure;
    if(!validReplyState(row))return false;
    if(['open','awaiting_carrier','resolved'].includes(row.status)){if(c!==null)return false;continue;}
    if(!stamped(c)||c.event.revision<=row.event.revision||!text(c.reason,500))return false;
    if(row.status==='withdrawn'?(c.action!=='withdraw_deficiency'||!validDueDate(c.withdrawnDate)||c.withdrawnDate<row.noticeDate||c.withdrawnDate>submissionCalendarDate(c.createdAt,'America/Chicago')||!validCollectionEvidence(c.evidence)):
      c.action!=='void_deficiency'||!text(c.sourceReference,200))return false;
  }
  return s.openCount===counts.open+counts.awaiting_carrier&&s.withdrawnCount===counts.withdrawn&&s.voidedCount===counts.voided&&(s.resolvedCount??0)===counts.resolved;
}
export function verifyDeficiencyHistory(s,filings,events){
  const entries=events.filter(e=>Object.hasOwn(deficiencyNames,e.action)||Object.hasOwn(replyNames,e.action));if(!s)return !entries.length;
  if(!validDeficiencies(s,filings))return false;
  const rows=new Map();
  for(const e of entries){
    if(Object.hasOwn(replyNames,e.action)){if(!applyRetainedReply(rows.get(e.data?.deficiencyId),e))return false;continue;}
    if(!validDeficiencyEvent(e))return false;
    const d=e.data;
    if(e.action==='record_deficiency'){
      if(rows.has(d.deficiencyId))return false;rows.set(d.deficiencyId,{...d,...stamp(e),status:'open',closure:null});
    }else{
      const row=rows.get(d.deficiencyId);if(!row||row.closure||row.resolution||row.event.sha256!==d.deficiencySha256||e.action==='void_deficiency'&&row.activeReply)return false;
      const withdrawal=e.action==='withdraw_deficiency';
      row.status=withdrawal?'withdrawn':'voided';
      row.closure={action:e.action,reason:d.reason,...(withdrawal?{withdrawnDate:d.withdrawnDate,evidence:d.evidence}:{sourceReference:d.sourceReference}),...stamp(e)};
    }
  }
  const ordered=[...rows.keys()];
  return ordered.length===s.items.length&&s.items.every((actual,i)=>{
    const expected=rows.get(actual.deficiencyId);
    if(!expected||actual.deficiencyId!==ordered[i])return false;
    const {replies,activeReply,resolution,...base}=actual,{replies:known,activeReply:active,resolution:outcome,...facts}=expected;
    return same(base,facts)&&same(known??[],replies??[])&&same(active??null,activeReply??null)&&same(outcome??null,resolution??null);
  });
}
export function deficiencyCommand(report,form,today){
  if(!report.file||!report.canManageDeficiencies)throw Error('Refresh the file to review carrier deficiency access.');
  const head={action:form.action,expectedRevision:report.revision,expectedSha256:report.sha256};
  if(form.action==='record_deficiency'){
    const f=report.filings.items.find(f=>f.filingId===form.filingId&&f.status==='recorded');
    if(!f||f.event.sha256!==form.filingSha256)throw Error('Select an active filing on this depreciation file.');
    const requestText=form.requestText.replace(/\r\n/g,'\n').trim();if(!paragraph(requestText))throw Error('Enter the carrier request in up to 2,000 characters.');
    if(!validDueDate(form.noticeDate)||form.noticeDate<f.filedDate||form.noticeDate>today)throw Error('Enter the actual notice date from filing through today.');
    if(form.dueDate&&!validDueDate(form.dueDate))throw Error('Enter the carrier’s stated due date or leave it blank.');
    const amountCents=form.amount.trim()?dollarsToCents(form.amount.trim()):null;if(!money(amountCents))throw Error('Use the stated dollar amount within 15 digits in cents.');
    return {...head,filingId:f.filingId,filingSha256:f.event.sha256,itemName:collectionText(form.itemName,200,'the deficiency item'),requestText,
      carrierReference:collectionText(form.carrierReference,200,'the carrier notice reference'),noticeDate:form.noticeDate,dueDate:form.dueDate||null,amountCents,evidence:collectionEvidence(form.evidence)};
  }
  const row=report.deficiencies.items.find(v=>v.deficiencyId===form.deficiencyId);
  if(!row||!['open','awaiting_carrier'].includes(row.status)||row.event.sha256!==form.deficiencySha256||form.action==='void_deficiency'&&row.activeReply)throw Error('Choose an unresolved deficiency eligible for this correction.');
  const change={...head,deficiencyId:row.deficiencyId,deficiencySha256:row.event.sha256,reason:collectionText(form.reason,500,'the closure reason')};
  if(form.action==='void_deficiency')return {...change,sourceReference:collectionText(form.sourceReference,200,'the correction source')};
  if(form.action!=='withdraw_deficiency'||!validDueDate(form.withdrawnDate)||form.withdrawnDate<row.noticeDate||form.withdrawnDate>today)throw Error('Enter the carrier withdrawal date from the notice date through today.');
  return {...change,withdrawnDate:form.withdrawnDate,evidence:collectionEvidence(form.evidence)};
}
