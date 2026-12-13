import {collectionEvidence,collectionText,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {submissionCalendarDate} from './supplement-submission.mjs';

export const filingChannels={carrier_portal:'Carrier portal',email:'Email',mail:'Mail',courier:'Courier',other:'Other'};
const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const sha=v=>typeof v==='string'&&/^[a-f\d]{64}$/.test(v);
const pin=e=>e&&id(e.id)&&Number.isSafeInteger(e.revision)&&e.revision>0&&sha(e.sha256);
const text=(v,max)=>typeof v==='string'&&v.length>0&&v===v.trim()&&v.length<=max&&!/\p{Cc}/u.test(v);
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const stamp=e=>({event:{id:e.id,revision:e.revision,sha256:e.sha256},actor:e.actor,createdAt:e.createdAt});
const audit=e=>e&&pin(e.event)&&typeof e.actor==='string'&&Boolean(e.actor.trim())&&Number.isFinite(Date.parse(e.createdAt));
export function validFilingCandidate(c){
  return c&&Number.isSafeInteger(c.packetVersion)&&c.packetVersion>0&&pin(c.packet)&&pin(c.review)&&c.review.revision>c.packet.revision&&
    text(c.title,200)&&typeof c.totalRequestedCents==='string'&&/^[1-9]\d{0,14}$/.test(c.totalRequestedCents);
}
function validFilingFacts(d,createdAt){
  return validFilingCandidate(d)&&id(d.filingId)&&text(d.carrierReference,200)&&validDueDate(d.filedDate)&&d.filedDate<=submissionCalendarDate(createdAt,'America/Chicago')&&
    (d.channel===null||Object.hasOwn(filingChannels,d.channel))&&(d.recipientName===null||text(d.recipientName,200))&&validCollectionEvidence(d.evidence);
}
export function validFilingEvent(e){
  if(!e?.data||!Number.isFinite(Date.parse(e.createdAt)))return false;
  const d=e.data;
  return e.action==='record_filing'?validFilingFacts(d,e.createdAt)&&e.id===d.filingId:
    e.action==='void_filing_receipt'&&id(d.filingId)&&sha(d.filingSha256)&&text(d.reason,500)&&text(d.sourceReference,200);
}
export function validFilingList(s){
  if(!Array.isArray(s?.items))return false;
  const ids=new Set(),active=new Set();let current=null;
  for(const f of s.items){
    if(!audit(f)||!validFilingFacts(f,f.createdAt)||ids.has(f.filingId)||f.event.id!==f.filingId||f.event.revision<=f.review.revision)return false;
    ids.add(f.filingId);
    if(f.status==='recorded'&&f.voided===null){
      if(active.has(f.packetVersion))return false;active.add(f.packetVersion);if(!current||f.packetVersion>current.packetVersion)current=f;
    }else if(f.status!=='voided'||!audit(f.voided)||f.voided.event.revision<=f.event.revision||!text(f.voided.reason,500)||!text(f.voided.sourceReference,200))return false;
  }
  return same(current,s.current);
}
export function verifyFilingEvents(s,events){
  const actions=events.filter(e=>['record_filing','void_filing_receipt'].includes(e.action));if(!s)return !actions.length;
  if(!validFilingList(s))return false;
  const rows=new Map(),byHash=new Map(events.map(e=>[e.sha256,e]));
  for(const e of actions){
    if(!validFilingEvent(e))return false;
    const d=e.data;
    if(e.action==='record_filing'){
      const p=byHash.get(d.packet.sha256),r=byHash.get(d.review.sha256);
      if(p?.action!=='prepare_packet'||r?.action!=='review_packet'||r.data.decision!=='accept'||p.revision!==d.packet.revision||p.id!==d.packet.id||
        r.id!==d.review.id||r.revision!==d.review.revision||!same(r.data.packet,d.packet)||p.data.version!==d.packetVersion||p.data.title!==d.title||
        r.revision>=e.revision||p.data.totalRequestedCents!==d.totalRequestedCents||d.filedDate<submissionCalendarDate(r.createdAt,'America/Chicago')||rows.has(e.id))return false;
      rows.set(e.id,{...d,...stamp(e),status:'recorded',voided:null});
    }else{
      const f=rows.get(d.filingId);if(!f||f.voided||f.event.sha256!==d.filingSha256)return false;
      Object.assign(f,{status:'voided',voided:{reason:d.reason,sourceReference:d.sourceReference,...stamp(e)}});
    }
  }
  return same([...rows.values()],s.items);
}
export function filingCommand(report,form,today){
  const head={action:form.action,expectedRevision:report.revision,expectedSha256:report.sha256};
  if(form.action==='void_filing_receipt'){
    const f=report.filings.items.find(v=>v.filingId===form.filingId);
    if(!report.canVoidFiling||f?.status!=='recorded'||f.event.sha256!==form.filingSha256||report.voidableFilingIds&&!report.voidableFilingIds.includes(f.filingId))throw Error('Select an active filing receipt eligible for correction.');
    return {...head,filingId:f.filingId,filingSha256:f.event.sha256,reason:collectionText(form.reason,500,'the receipt correction reason'),sourceReference:collectionText(form.sourceReference,200,'the correction source')};
  }
  const candidate=report.filingCandidates.find(v=>v.packetVersion===Number(form.packetVersion)&&v.review.sha256===form.reviewSha256),review=report.file.packetReviews?.items.find(v=>v.event.sha256===candidate?.review.sha256);
  if(!report.canRecordFiling||form.action!=='record_filing'||!candidate||!review||review.decision!=='accept')throw Error('Choose an independently accepted packet with an available filing receipt.');
  if(!validDueDate(form.filedDate)||form.filedDate<submissionCalendarDate(review.createdAt,'America/Chicago')||form.filedDate>today)throw Error('Enter the actual filing date from packet acceptance through today.');
  if(form.channel&&!Object.hasOwn(filingChannels,form.channel))throw Error('Select the observed filing channel.');
  return {...head,packetVersion:candidate.packetVersion,packetSha256:candidate.packet.sha256,reviewSha256:candidate.review.sha256,
    carrierReference:collectionText(form.carrierReference,200,'the carrier filing reference'),filedDate:form.filedDate,channel:form.channel||null,
    recipientName:form.recipientName.trim()?collectionText(form.recipientName,200,'the filing recipient'):null,evidence:collectionEvidence(form.evidence)};
}
