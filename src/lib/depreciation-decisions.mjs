import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionText,collectionEvidence,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
import {submissionCalendarDate} from './supplement-submission.mjs';
import {dollarsToCents} from './supplement-format.mjs';

const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const hash=v=>typeof v==='string'&&/^[a-f\d]{64}$/.test(v);
const pin=v=>v&&id(v.id)&&hash(v.sha256)&&Number.isSafeInteger(v.revision)&&v.revision>0;
const money=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
const text=(v,max)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v);
const reason=v=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=1000&&!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(v);
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const stamp=e=>({actor:e.actor,createdAt:e.createdAt,event:{id:e.id,revision:e.revision,sha256:e.sha256}});
const stamped=v=>v&&pin(v.event)&&typeof v.actor==='string'&&Boolean(v.actor.trim())&&Number.isFinite(Date.parse(v.createdAt));
const portion=(n,r)=>money(n)&&(n==='0'?r===null:reason(r));
function validNotice(d,createdAt){
  return d&&id(d.decisionId)&&pin(d.filing)&&d.filing.id===d.filingId&&Number.isSafeInteger(d.packetVersion)&&d.packetVersion>0&&text(d.carrierReference,200)&&
    validDueDate(d.decisionDate)&&d.decisionDate<=submissionCalendarDate(createdAt,'America/Chicago')&&validCollectionEvidence(d.evidence)&&
    portion(d.approvedCents,d.approvedReason)&&portion(d.deniedCents,d.deniedReason)&&(d.approvedCents!=='0'||d.deniedCents!=='0');
}
export function validDecisionEvent(e){
  const d=e?.data;if(!d||!Number.isFinite(Date.parse(e.createdAt)))return false;
  return e.action==='record_carrier_decision'?validNotice(d,e.createdAt)&&d.decisionId===e.id:
    e.action==='void_carrier_decision'&&id(d.decisionId)&&hash(d.decisionSha256)&&text(d.reason,500)&&text(d.sourceReference,200);
}
export function validDecisionState(state,filings){
  if(!Array.isArray(state?.items)||!Array.isArray(state.byFiling))return false;
  const byId=new Map((filings?.items??[]).map(f=>[f.filingId,f])),figures=new Map(),ids=new Set();
  for(const d of state.items){
    const f=byId.get(d?.filingId);
    if(!stamped(d)||!f||!validNotice(d,d.createdAt)||ids.has(d.decisionId)||d.event.id!==d.decisionId||d.event.revision<=f.event.revision||!same(f.event,d.filing)||
      d.packetVersion!==f.packetVersion||d.decisionDate<f.filedDate)return false;
    ids.add(d.decisionId);
    if(d.status==='voided'){
      if(!stamped(d.voided)||d.voided.event.revision<=d.event.revision||!text(d.voided.reason,500)||!text(d.voided.sourceReference,200))return false;continue;
    }
    if(d.status!=='recorded'||d.voided!==null||f.status!=='recorded')return false;
    const prior=figures.get(d.filingId)??{approved:0n,denied:0n};
    prior.approved+=BigInt(d.approvedCents);prior.denied+=BigInt(d.deniedCents);figures.set(d.filingId,prior);
  }
  const active=[...byId.values()].filter(f=>f.status==='recorded');if(active.length!==state.byFiling.length)return false;
  let current=null;
  for(const [index,f] of active.entries()){
    const row=state.byFiling[index],v=figures.get(f.filingId)??{approved:0n,denied:0n},outstanding=BigInt(f.totalRequestedCents)-v.approved-v.denied;
    if(outstanding<0||!row||row.filingId!==f.filingId||!same(row.filing,f.event)||row.packetVersion!==f.packetVersion||row.requestedCents!==f.totalRequestedCents||
      row.approvedCents!==String(v.approved)||row.deniedCents!==String(v.denied)||row.outstandingCents!==String(outstanding))return false;
    if(filings.current?.filingId===f.filingId)current=row;
  }
  return same(current,state.current);
}
export function verifyDecisionEvents(state,filings,events){
  const selected=events.filter(e=>['record_carrier_decision','void_carrier_decision'].includes(e.action));if(!state)return !selected.length;
  if(!validDecisionState(state,filings))return false;
  const rows=new Map();
  for(const e of selected){
    if(!validDecisionEvent(e))return false;const d=e.data;
    if(e.action==='record_carrier_decision'){if(rows.has(d.decisionId))return false;rows.set(d.decisionId,{...d,...stamp(e),status:'recorded',voided:null});}
    else{
      const row=rows.get(d.decisionId);if(!row||row.status!=='recorded'||d.decisionSha256!==row.event.sha256)return false;
      row.status='voided';row.voided={...stamp(e),reason:d.reason,sourceReference:d.sourceReference};
    }
  }
  return same([...rows.values()],state.items);
}
export function carrierDecisionCommand(report,form,today){
  if(!report.canManageDecisions)throw Error('Refresh the active filing and your permissions before changing a carrier decision.');
  const head={action:form.action,expectedRevision:report.revision,expectedSha256:report.sha256},state=report.carrierDecisions;
  if(form.action==='void_carrier_decision'){
    const d=state.items.find(d=>d.decisionId===form.decisionId);
    if(d?.status!=='recorded'||d.event.sha256!==form.decisionSha256||report.voidableDecisionIds&&!report.voidableDecisionIds.includes(d.decisionId))throw Error('Select an eligible current carrier decision to correct.');
    return {...head,decisionId:d.decisionId,decisionSha256:d.event.sha256,reason:collectionText(form.reason,500,'the correction reason'),sourceReference:collectionText(form.sourceReference,200,'the correction source')};
  }
  const f=report.filings.items.find(f=>f.filingId===form.filingId&&f.status==='recorded'),balance=state.byFiling.find(b=>b.filingId===form.filingId);
  if(form.action!=='record_carrier_decision'||!f||f.event.sha256!==form.filingSha256||!balance)throw Error('Select an active filing from this depreciation file.');
  if(!validDueDate(form.decisionDate)||form.decisionDate<f.filedDate||form.decisionDate>today)throw Error('Enter the actual decision date from filing through today.');
  const amounts={};
  for(const k of ['approved','denied']){
    const n=dollarsToCents(form[k].trim()||'0'),r=form[k+'Reason'].replace(/\r\n/g,'\n').trim()||null;
    if(!portion(n,r))throw Error('Enter a sourced reason for each positive amount and leave the reason blank for zero.');
    amounts[k+'Cents']=n;amounts[k+'Reason']=r;
  }
  const total=BigInt(amounts.approvedCents)+BigInt(amounts.deniedCents);if(!total||total>BigInt(balance.outstandingCents))throw Error('The decision must address a positive amount within the filing’s outstanding balance.');
  return {...head,filingId:f.filingId,filingSha256:f.event.sha256,decisionDate:form.decisionDate,carrierReference:collectionText(form.carrierReference,200,'the carrier decision reference'),...amounts,evidence:collectionEvidence(form.evidence)};
}
