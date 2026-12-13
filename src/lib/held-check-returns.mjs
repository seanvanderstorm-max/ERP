import {eventPin,same,validPin,uid,money} from './collection-applications.mjs';
import {collectionEvidence,collectionText,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {checkKinds} from './held-checks.mjs';
import {submissionCalendarDate} from './supplement-submission.mjs';
const wording=v=>typeof v==='string'&&Boolean(v.trim());
export function checkSourcePin(c){
  return c&&validPin(c)&&uid(c.checkId)&&Object.hasOwn(checkKinds,c.kind)&&[c.checkReference,c.holder,c.sourceReference].every(wording)&&
    validDueDate(c.checkDate)&&[c.faceCents,c.releasedCents,c.remainingCents].every(money)&&c.faceCents!=='0'&&BigInt(c.faceCents)===BigInt(c.releasedCents)+BigInt(c.remainingCents);
}
export function sameInstrumentAtOrBefore(c,current){
  return checkSourcePin(c)&&c.checkId===current.checkId&&c.revision<=current.revision&&c.faceCents===current.faceCents&&c.checkDate===current.checkDate&&
    c.holder===current.holder&&c.checkReference===current.checkReference&&c.sourceReference===(current.checkSourceReference??current.sourceReference)&&
    c.kind===current.kind&&BigInt(c.releasedCents)<=BigInt(current.releasedCents)&&(c.revision!==current.revision||c.sha256===current.sha256);
}
export function validActiveReturn(r,current){
  return r&&validPin(r.event)&&sameInstrumentAtOrBefore(r.check,current)&&validDueDate(r.returnDate)&&r.returnDate>=r.check.checkDate&&
    [r.returnedBy,r.reason,r.sourceReference].every(wording)&&validCollectionEvidence(r.evidence);
}
export function validReturnJournal(events,active,claim,check){
  if(!Array.isArray(events))return false;
  let head=null,opened=null;
  for(const e of events){
    const d=e?.data;
    if(!d||!validPin(e)||e.revision!==(head?.revision??0)+1||e.previousSha256!==(head?.sha256??null)||e.claimId!==claim.id||e.jobId!==claim.jobId||e.branchId!==claim.branchId||
      e.checkId!==check.checkId||e.financialEffect!=='none'||!wording(e.actor)||!Number.isFinite(Date.parse(e.createdAt))||
      !sameInstrumentAtOrBefore(d.check,check)||!wording(d.reason)||!wording(d.sourceReference)||!validCollectionEvidence(d.evidence))return false;
    if(e.action==='record_return'){
      if(opened)return false;
      opened={...d,event:eventPin(e)};
      if(!validActiveReturn(opened,check)||opened.returnDate>submissionCalendarDate(e.createdAt,'America/Chicago'))return false;
    }else if(e.action==='void_return'){
      if(!opened||!same(d.original,opened.event)||!same(d.check,opened.check))return false;
      opened=null;
    }else return false;
    head=e;
  }
  return same(opened,active);
}
export function validReturnRegister(r,claim,check){
  return r&&r.financialEffect==='none'&&typeof r.canManage==='boolean'&&checkSourcePin(r.check)&&sameInstrumentAtOrBefore(r.check,check)&&r.check.sha256===check.sha256&&
    validReturnJournal(r.events,r.active,claim,r.check)&&r.revision===(r.events.at(-1)?.revision??0)&&r.sha256===(r.events.at(-1)?.sha256??null);
}
export function returnCommand(r,draft,today=submissionCalendarDate(Date.now(),'America/Chicago')){
  if(!r?.canManage)throw Error('Reopen this check to verify permission to record a bank notice.');
  const body={action:draft.action,expectedRevision:r.revision,expectedSha256:r.sha256,reason:collectionText(draft.reason,500,'the reason from the notice'),
    sourceReference:collectionText(draft.sourceReference,200,'the notice reference'),evidence:collectionEvidence(draft.evidence)};
  if(draft.action==='void_return'&&r.active&&draft.returnSha256===r.active.event.sha256)return {...body,returnSha256:draft.returnSha256};
  if(draft.action!=='record_return'||r.active)throw Error('Refresh the current bank return before recording a change.');
  if(!validDueDate(draft.returnDate)||draft.returnDate<r.check.checkDate||draft.returnDate>today)throw Error('Enter the actual return day from the check issue date through today.');
  return {...body,checkRevision:r.check.revision,checkSha256:r.check.sha256,returnDate:draft.returnDate,returnedBy:collectionText(draft.returnedBy,200,'the bank or payer reporting the return')};
}
