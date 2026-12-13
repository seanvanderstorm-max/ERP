import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionText} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const pin=p=>p&&id(p.id)&&Number.isSafeInteger(p.revision)&&p.revision>0&&sha(p.sha256);
const word=v=>typeof v==='string'&&Boolean(v.trim());
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const staff=s=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
const pinEvent=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
export function utcTime(v){
  if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(v)||
    v.endsWith('-00:00')||!validDueDate(v.slice(0,10)))return null;
  const n=Date.parse(v);return Number.isFinite(n)?new Date(n).toISOString():null;
}
function validTransfer(d){
  return Boolean(d&&id(d.handoffId)&&[d.releasedBy,d.receivedBy,d.sourceReference].every(word)&&staff(d.releasedBy)!==staff(d.receivedBy)&&
    utcTime(d.transferredAt)!==null&&utcTime(d.transferredAt)===d.transferredAtUtc&&(d.previousHandoff===null||pin(d.previousHandoff)));
}
export function validCustodyChange(e){
  if(e?.action==='transfer_custody')return validTransfer(e.data)&&e.data.handoffId===e.id;
  const d=e?.data;return Boolean(e?.action==='void_custody_handoff'&&d&&id(d.handoffId)&&sha(d.handoffSha256)&&word(d.reason)&&word(d.sourceReference));
}
export function validCustodyState(c){
  if(!c||!Array.isArray(c.items))return false;
  const seen=new Set();let current=null,revision=0;
  for(const row of c.items){
    if(!validTransfer(row)||!pin(row.receipt)||row.receipt.id!==row.handoffId||seen.has(row.handoffId)||row.receipt.revision<=revision||!word(row.actor)||!Number.isFinite(Date.parse(row.createdAt)))return false;
    seen.add(row.handoffId);revision=row.receipt.revision;
    if(row.status==='voided'){
      const v=row.voided;if(!v||!word(v.reason)||!word(v.sourceReference)||!pin(v.event)||v.event.revision<=row.receipt.revision||!word(v.actor)||!Number.isFinite(Date.parse(v.createdAt)))return false;
      continue;
    }
    if(row.status!=='recorded'||row.voided!==null||!same(row.previousHandoff,current?.receipt??null)||
      current&&(staff(current.receivedBy)!==staff(row.releasedBy)||row.transferredAtUtc<current.transferredAtUtc))return false;
    current=row;
  }
  return c.currentCustodian===(current?.receivedBy??null)&&same(c.latestHandoff,current?.receipt??null);
}
export function custodyCommand(report,form,now=Date.now()){
  if(!report.case||!report.canManageCustody)throw Error('Reopen this case to review custody access.');
  const head={expectedRevision:report.revision,expectedSha256:report.sha256},latest=report.custody.latestHandoff;
  if(form.handoffId){
    if(form.handoffId!==latest?.id)throw Error('Select the latest active custody handoff.');
    return {...head,action:'void_custody_handoff',handoffId:latest.id,handoffSha256:latest.sha256,
      reason:collectionText(form.reason,500,'the void reason'),sourceReference:collectionText(form.sourceReference,200,'the correction source')};
  }
  const releasedBy=collectionText(form.releasedBy,200,'the person or desk releasing the check'),receivedBy=collectionText(form.receivedBy,200,'the person or desk receiving the check');
  if(staff(releasedBy)===staff(receivedBy))throw Error('Enter two different custody parties.');
  if(latest&&staff(report.custody.currentCustodian)!==staff(releasedBy))throw Error('The release must come from the current observed custodian.');
  const civil=form.localTime.length===16?form.localTime+':00':form.localTime,transferredAt=civil+form.offset.trim().toUpperCase(),utc=utcTime(transferredAt);
  const previous=report.custody.items.find(r=>r.handoffId===latest?.id);
  if(!utc||civil.slice(0,10)<report.case.heldCheck.checkDate||Date.parse(utc)>now||previous&&utc<previous.transferredAtUtc)
    throw Error('Enter the actual handoff time and UTC offset, in sequence from check issuance through now.');
  return {...head,action:'transfer_custody',releasedBy,receivedBy,transferredAt,sourceReference:collectionText(form.sourceReference,200,'the custody source reference')};
}
export function verifyCustodySource(state,events,checkDate){
  const items=[],active=[];
  for(const e of events){
    if(!['transfer_custody','void_custody_handoff'].includes(e.action))continue;
    if(!validCustodyChange(e))return false;
    const d=e.data,audit={actor:e.actor,createdAt:e.createdAt},latest=active.at(-1);
    if(e.action==='transfer_custody'){
      if(d.transferredAt.slice(0,10)<checkDate||Date.parse(d.transferredAtUtc)>Date.parse(e.createdAt)||!same(d.previousHandoff,latest?.receipt??null)||
        latest&&(staff(d.releasedBy)!==staff(latest.receivedBy)||d.transferredAtUtc<latest.transferredAtUtc))return false;
      const r={...d,...audit,status:'recorded',voided:null,receipt:pinEvent(e)};items.push(r);active.push(r);
    }else{
      if(!latest||latest.handoffId!==d.handoffId||latest.receipt.sha256!==d.handoffSha256)return false;
      latest.status='voided';latest.voided={reason:d.reason,sourceReference:d.sourceReference,...audit,event:pinEvent(e)};active.pop();
    }
  }
  return state?validCustodyState(state)&&same(state.items,items):items.length===0;
}
