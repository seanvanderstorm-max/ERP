import {eventPin,money,same,uid,validPin} from './collection-applications.mjs';
import {collectionEvidence,collectionText,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {dollarsToCents} from './supplement-format.mjs';

export const disputeDispositions={payer_accepts_charges:'Payer accepts charges',company_concession:'Company concession',clarified:'Clarified',other:'Other'};
const stamp=v=>validPin(v?.event)&&typeof v.actor==='string'&&v.actor.trim()&&Number.isFinite(Date.parse(v.createdAt));
const text=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v);
const reason=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=1000&&!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(v);
const facts=v=>money(v.amountCents)&&v.amountCents!=='0'&&reason(v.reason)&&text(v.sourceReference,200)&&validCollectionEvidence(v.evidence);
export function validResolutionState(s,d){
  if(!s)return true;
  if(!Array.isArray(s.items)||!money(s.resolvedCents)||!money(s.remainingCents))return false;
  const seen=new Set();let retained=0n;
  for(const r of s.items){
    if(!stamp(r)||!facts(r)||!uid(r.resolutionId)||r.event.id!==r.resolutionId||r.event.revision<=1||seen.has(r.event.id)||!validDueDate(r.resolvedDate)||r.resolvedDate<d.disputedDate||
      !Object.hasOwn(disputeDispositions,r.disposition)||!Array.isArray(r.reopenings))return false;
    seen.add(r.event.id);let reopened=0n,last=r.event.revision;
    for(const v of r.reopenings){
      if(!stamp(v)||!facts(v)||v.reopenId!==v.event.id||v.event.revision<=last||seen.has(v.event.id)||v.resolutionId!==r.resolutionId||v.resolutionSha256!==r.event.sha256||
        !validDueDate(v.reopenedDate)||v.reopenedDate<r.resolvedDate)return false;
      seen.add(v.event.id);last=v.event.revision;reopened+=BigInt(v.amountCents);
    }
    const net=BigInt(r.amountCents)-reopened;
    if(net<0n||r.reopenedCents!==String(reopened)||r.remainingResolvedCents!==String(net))return false;retained+=net;
  }
  if(d.status==='voided')return !s.items.length&&s.resolvedCents==='0'&&s.remainingCents==='0';
  const remaining=BigInt(d.amountCents)-retained;
  return s.resolvedCents===String(retained)&&remaining>=0n&&s.remainingCents===String(remaining)&&(d.status==='resolved')===(remaining===0n);
}
export function lastDisputeEvent(d){
  let current=d.followups?.current?.event??d.opened.event;
  for(const r of d.resolution?.items??[]){const e=r.reopenings.at(-1)?.event??r.event;if(e.revision>current.revision)current=e;}
  return current;
}
export function validResolutionEvent(e,d){
  const row=d.resolution?.items.find(v=>v.resolutionId===e.data.resolutionId);
  const v=e.action==='record_resolution'?row:row?.reopenings.find(x=>x.reopenId===e.data.reopenId);
  if(!v||!same(v.event,eventPin(e))||v.actor!==e.actor||v.createdAt!==e.createdAt)return false;
  const keys=e.action==='record_resolution'?['resolutionId','resolvedDate','disposition']:['reopenId','resolutionSha256','resolutionId','reopenedDate'];
  return [...keys,'amountCents','reason','sourceReference','evidence'].every(k=>same(e.data[k],v[k]));
}
export function validResolutionDetail(detail){
  const d=detail.dispute,s=detail.resolution;
  if(!s||!validResolutionState(s,d)||!money(detail.reopenAvailableCents)||BigInt(detail.reopenAvailableCents)>BigInt(s.resolvedCents)||
    typeof detail.canResolve!=='boolean'||typeof detail.canReopen!=='boolean'||(d.resolution?!same(s,d.resolution):s.items.length!==0))return false;
  return (!detail.canResolve||d.status==='open'&&s.remainingCents!=='0')&&(!detail.canReopen||detail.reopenAvailableCents!=='0'&&d.status!=='voided');
}
export function resolutionCommand(detail,form,today){
  const d=detail.dispute,s=detail.resolution,isReopen=form.action==='reopen_resolution',row=isReopen?s.items.find(v=>v.resolutionId===form.resolutionId):null;
  if(!validResolutionDetail(detail)||(isReopen?!detail.canReopen||!row:!detail.canResolve))throw Error('Refresh this dispute and choose an available resolution action.');
  const amountCents=dollarsToCents(form.amount.trim()),date=form.date,why=form.reason.replace(/\r\n/g,'\n').trim();
  if(!money(amountCents)||amountCents==='0'||BigInt(amountCents)>BigInt(isReopen?row.remainingResolvedCents:s.remainingCents)||isReopen&&BigInt(amountCents)>BigInt(detail.reopenAvailableCents))
    throw Error('Enter a positive amount within the available dispute and payer balances.');
  if(!validDueDate(date)||date>today||date<(isReopen?row.resolvedDate:d.disputedDate))throw Error('Enter the actual decision date from its source event through today.');
  if(!reason(why))throw Error('Explain the resolution or reopening in up to 1,000 characters.');
  const common={action:form.action,expectedRevision:d.revision,expectedSha256:d.sha256,amountCents,reason:why,
    sourceReference:collectionText(form.sourceReference,200,'the decision source'),evidence:collectionEvidence(form.evidence)};
  if(isReopen)return {...common,resolutionId:row.resolutionId,resolutionSha256:row.event.sha256,reopenedDate:date};
  if(!Object.hasOwn(disputeDispositions,form.disposition))throw Error('Select the sourced disposition.');
  return {...common,resolvedDate:date,disposition:form.disposition};
}
