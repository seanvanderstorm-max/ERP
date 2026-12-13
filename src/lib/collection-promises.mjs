import {digest,eventPin,money,same,uid,validPin} from './collection-applications.mjs';
import {collectionEvidence,collectionText,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {disputeReason,retainedInvoice,retainedPayer,validJobCollectionPage} from './collection-disputes.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {dollarsToCents} from './supplement-format.mjs';
import {fulfillmentHead,validFulfillment,validFulfillmentDetail,validFulfillmentEvent} from './collection-promise-fulfillment.mjs';

const single=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v);
const validStamp=s=>validPin(s?.event)&&single(s.actor,300)&&Number.isFinite(Date.parse(s.createdAt));
const positive=v=>money(v)&&v!=='0';
const scope=(r,job)=>r?.jobId===job.id&&r.branchId===job.branchId&&r.customerId===job.customerId;
const termKeys=['promisedBy','promisedCents','promiseDate','expectedDate','sourceKind','sourceReference','evidence'];
const sameTerms=(a,b)=>a&&b&&termKeys.every(k=>same(a[k],b[k]));
const revisionReason=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=1000&&!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(v);
export function validPromiseTerms(v,invoiceDate){return v&&single(v.promisedBy,200)&&positive(v.promisedCents)&&validDueDate(v.promiseDate)&&v.promiseDate>=invoiceDate&&
  validDueDate(v.expectedDate)&&v.expectedDate>=v.promiseDate&&['conversation','written'].includes(v.sourceKind)&&single(v.sourceReference,200)&&(v.evidence===null||validCollectionEvidence(v.evidence));}
export function validPromise(p,job){
  if(!scope(p,job)||!uid(p.promiseId)||!digest(p.sha256)||p.financialEffect!=='none'||!retainedInvoice(p.invoice)||!retainedPayer(p.payer)||
    !validStamp(p.original)||p.original.event.id!==p.promiseId||p.original.event.revision!==1||!validPromiseTerms(p.original,p.invoice.invoiceDate)||
    BigInt(p.original.promisedCents)>BigInt(p.payer.outstandingCents))return false;
  if(p.dispute!==null&&(!uid(p.dispute?.disputeId)||!validPin(p.dispute.event)||!positive(p.dispute.amountCents)||BigInt(p.original.promisedCents)>BigInt(p.dispute.amountCents)))return false;
  let active=p.original;
  if(p.revisions){
    if(!Array.isArray(p.revisions.items)||!p.revisions.items.length)return false;
    for(const v of p.revisions.items){
      if(!validStamp(v)||!same(v.prior,active.event)||v.event.revision<=active.event.revision||!validPromiseTerms(v,active.promiseDate)||!revisionReason(v.reason)||
        v.promisedCents===active.promisedCents&&v.expectedDate===active.expectedDate||BigInt(v.promisedCents)>BigInt(p.payer.outstandingCents)||p.dispute&&BigInt(v.promisedCents)>BigInt(p.dispute.amountCents))return false;
      active=v;
    }
  }
  if(!sameTerms(p.current,active)||!same(p.current.event,active.event)||p.current.actor!==active.actor||p.current.createdAt!==active.createdAt)return false;
  if(!validFulfillment(p.fulfillment,p))return false;
  const latest=fulfillmentHead(p);
  if(p.status==='active'||p.status==='fulfilled')return (p.status!=='fulfilled'||p.fulfillment?.remainingCents==='0')&&p.voided===null&&p.revision===latest.revision&&p.sha256===latest.sha256;
  const v=p.voided;
  return p.status==='voided'&&validStamp(v)&&revisionReason(v.reason)&&single(v.sourceReference,200)&&v.event.revision>latest.revision&&p.sha256===v.event.sha256&&p.revision===v.event.revision;
}
export function validPromisePage(r,job,after){return typeof r?.canRecord==='boolean'&&validJobCollectionPage(r,x=>x?.promiseId,after,p=>validPromise(p,job));}
export function validPromiseDetail(r,job,id){
  const p=r?.promise;
  if(!validPromise(p,job)||p.promiseId!==id||typeof r.canManage!=='boolean'||typeof r.canVoid!=='boolean'||!Array.isArray(r.events)||r.events.length!==p.revision)return false;
  for(const [i,e] of r.events.entries()){
    if(!scope(e,job)||!validPin(e)||e.promiseId!==id||e.revision!==i+1||e.previousSha256!==(i?r.events[i-1].sha256:null)||e.financialEffect!=='none')return false;
    if(['match_promise_receipt','void_promise_match'].includes(e.action)){if(!validFulfillmentEvent(e,p))return false;continue;}
    const target=e.action==='revise'?p.revisions?.items.find(v=>v.event.revision===e.revision):i?p.voided:p.original;
    if(!target||!same(eventPin(e),target.event)||e.actor!==target.actor||e.createdAt!==target.createdAt)return false;
    if(i===0){
      if(e.action!=='record'||e.data.promiseId!==id||!['invoice','payer','dispute'].every(k=>same(e.data[k],p[k]))||!termKeys.every(k=>same(e.data.terms[k],target[k])))return false;
    }else if(e.action==='revise'){
      if(!sameTerms(e.data.terms,target)||!same(e.data.prior,target.prior)||e.data.reason!==target.reason)return false;
    }else if(e.action!=='void'||e.data.reason!==target.reason||e.data.sourceReference!==target.sourceReference)return false;
  }
  return r.events.at(-1).sha256===p.sha256&&(!Object.hasOwn(r,'canRevise')||validRevisionCapacity(r))&&(!Object.hasOwn(r,'fulfillment')||validFulfillmentDetail(r));
}
export function validPromiseCapacity(c,target,disputeId){
  if(typeof c?.canRecord!=='boolean'||!retainedInvoice(c.invoice)||c.invoice.sourceId!==target.sourceId||c.invoice.review.sha256!==target.reviewSha256||!retainedPayer(c.payer)||
    c.payer.payerIndex!==target.payerIndex||!money(c.promisedCents)||!money(c.availableCents)||BigInt(c.promisedCents)+BigInt(c.availableCents)!==BigInt(c.payer.outstandingCents))return false;
  if(!disputeId)return c.dispute===null;
  const d=c.dispute;if(d?.disputeId!==disputeId||!positive(d.amountCents)||!money(d.promisedCents)||!money(d.availableCents))return false;
  const disputed=d.remainingDisputedCents??d.amountCents;if(!money(disputed)||BigInt(disputed)>BigInt(d.amountCents))return false;
  const remaining=BigInt(disputed)-BigInt(d.promisedCents);
  return d.availableCents===String(remaining<0n?0n:remaining);
}
function enteredTerms(form){
  return {promisedBy:collectionText(form.promisedBy,200,'the actual person who promised payment'),promisedCents:dollarsToCents(form.amount.trim()),promiseDate:form.promiseDate,expectedDate:form.expectedDate,sourceKind:form.sourceKind,
    sourceReference:collectionText(form.sourceReference,200,'the promise source'),evidence:form.attach?collectionEvidence(form.evidence):null};
}
export function recordPromiseCommand(capacity,form,dispute,today){
  const c=capacity;if(!c?.canRecord||((c.dispute?.disputeId??null)!==(dispute?.disputeId??null)))throw Error('Refresh this verified payer balance before recording a promise.');
  const terms=enteredTerms(form),amount=terms.promisedCents;
  if(!positive(amount)||BigInt(amount)>BigInt(c.availableCents)||c.dispute&&BigInt(amount)>BigInt(c.dispute.availableCents))throw Error('Enter a positive promise within the payer’s available amount and the selected dispute balance.');
  if(!validPromiseTerms(terms,c.invoice.invoiceDate)||terms.promiseDate>today||dispute&&terms.promiseDate<dispute.disputedDate)throw Error('Use the observed promise date through today and an expected payment date on or after it.');
  return {action:'record',invoiceSourceId:c.invoice.sourceId,invoiceSha256:c.invoice.review.sha256,payerIndex:c.payer.payerIndex,disputeId:c.dispute?.disputeId??null,...terms};
}
export function validRevisionCapacity(detail){
  const p=detail.promise,c=detail.revisionCapacity;
  if(typeof detail.canRevise!=='boolean')return false;
  if(c===null)return !detail.canRevise;
  if(!money(c?.payerMaximumCents)||!money(c.maximumCents)||!positive(c.minimumCents)||typeof c.sourceCurrent!=='boolean'||
    BigInt(c.payerMaximumCents)>BigInt(p.payer.outstandingCents)||(p.dispute?(!money(c.disputeMaximumCents)||BigInt(c.disputeMaximumCents)>BigInt(p.dispute.amountCents)):c.disputeMaximumCents!==null))return false;
  const caps=[c.payerMaximumCents,...(p.dispute?[c.disputeMaximumCents]:[]),...(!c.sourceCurrent?[p.current.promisedCents]:[])].map(BigInt);
  return c.maximumCents===String(caps.reduce((a,b)=>a<b?a:b))&&c.minimumCents===(p.fulfillment?.matchedCents&&p.fulfillment.matchedCents!=='0'?p.fulfillment.matchedCents:'1')&&
    (!detail.canRevise||p.status==='active'&&BigInt(c.minimumCents)<=BigInt(c.maximumCents));
}
export function revisePromiseCommand(detail,form,today){
  const p=detail.promise,c=detail.revisionCapacity;if(!detail.canRevise||!validRevisionCapacity(detail))throw Error('Reopen the current promise to check its revision limits.');
  const terms=enteredTerms(form),amount=terms.promisedCents;
  if(!positive(amount)||BigInt(amount)<BigInt(c.minimumCents)||BigInt(amount)>BigInt(c.maximumCents))throw Error('Enter a revised amount within the available promise limit.');
  if(!validPromiseTerms(terms,p.current.promiseDate)||terms.promiseDate>today)throw Error('Use the actual renegotiation date through today and the agreed expected date on or after it.');
  if(amount===p.current.promisedCents&&terms.expectedDate===p.current.expectedDate)throw Error('Enter the changed promise amount or expected payment date.');
  return {action:'revise',expectedRevision:p.revision,expectedSha256:p.sha256,...terms,reason:disputeReason(form.reason)};
}
