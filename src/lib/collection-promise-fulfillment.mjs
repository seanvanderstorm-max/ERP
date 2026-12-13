import {applicationSource,candidateKey,eventPin,money,same,uid,validApplicationCandidates,validApplicationFacts,validPin,validSourceOrigin} from './collection-applications.mjs';
import {collectionText} from './mortgage-endorsements.mjs';
import {dollarsToCents} from './supplement-format.mjs';

const normalized=v=>v.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
const stamp=v=>validPin(v?.event)&&typeof v.actor==='string'&&v.actor.trim()&&Number.isFinite(Date.parse(v.createdAt));
const text=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v);
function eligible(application,source,promise){
  if(!validApplicationFacts(application)||!applicationSource(source)||!validSourceOrigin(application,source)||application.payerRole!==promise.payer.payerRole||
    normalized(application.payerName)!==normalized(promise.payer.payerName)||application.applicationDate<promise.original.promiseDate||application.invoiceCents!==promise.invoice.invoiceCents||
    application.invoiceDate!==promise.invoice.invoiceDate)return false;
  if(source.kind==='roofus'&&promise.invoice.source.kind==='roofus')return source.invoiceId===promise.invoice.source.invoiceId&&source.invoiceVersionId===promise.invoice.source.invoiceVersionId;
  if(source.kind==='external'&&promise.invoice.source.kind==='external'&&normalized(application.sourceSystem)===normalized(promise.invoice.sourceSystem)&&
    normalized(application.accountReference)!==normalized(promise.invoice.accountReference))return false;
  return normalized(application.invoiceReference)===normalized(promise.invoice.invoiceReference);
}
export function promiseCandidates(r,kind,cursor,promise){return validApplicationCandidates(r,kind,cursor,promise.payer.payerRole)&&r.items.every(v=>eligible(v,v.source,promise));}
export function validFulfillment(state,promise){
  if(!state)return true;
  if(!Array.isArray(state.items)||!money(state.matchedCents)||!money(state.remainingCents))return false;
  const terms=[promise.original,...(promise.revisions?.items??[])],used=new Set(),sources=new Map();let total=0n;
  for(const match of state.items){
    if(!stamp(match)||!uid(match.matchId)||used.has(match.matchId)||match.event.id!==match.matchId||match.promiseId!==promise.promiseId||!money(match.amountCents)||match.amountCents==='0'||
      !text(match.sourceReference,200)||!eligible(match.application,match.source,promise)||BigInt(match.amountCents)>BigInt(match.application.appliedCents))return false;
    const edition=terms.filter(t=>t.event.revision<match.event.revision).at(-1);
    if(!edition||!same(match.terms,edition.event)||BigInt(match.amountCents)>BigInt(edition.promisedCents))return false;used.add(match.matchId);
    if(match.status==='voided'){
      if(!stamp(match.voided)||match.voided.event.revision<=match.event.revision||!text(match.voided.reason,500)||!text(match.voided.sourceReference,200))return false;
    }else{
      if(match.status!=='recorded'||match.voided!==null)return false;
      const k=candidateKey(match),sum=(sources.get(k)??0n)+BigInt(match.amountCents);sources.set(k,sum);total+=BigInt(match.amountCents);
      if(sum>BigInt(match.application.appliedCents))return false;
    }
  }
  const open=BigInt(promise.current.promisedCents)-total;
  return total===BigInt(state.matchedCents)&&open>=0n&&(promise.status==='voided'?total===0n&&state.remainingCents==='0':state.remainingCents===String(open)&&((promise.status==='fulfilled')===(open===0n)));
}
export function fulfillmentHead(promise){
  let head=promise.current.event;
  for(const m of promise.fulfillment?.items??[]){const pin=m.voided?.event??m.event;if(pin.revision>head.revision)head=pin;}
  return head;
}
export function validFulfillmentEvent(e,p){
  if(!p.fulfillment)return false;const data=e.data;
  const row=p.fulfillment.items.find(m=>m.matchId===data.matchId);if(!row)return false;
  if(e.action==='match_promise_receipt')return row.event.id===e.id&&same(row.event,eventPin(e))&&e.actor===row.actor&&e.createdAt===row.createdAt&&
    ['matchId','promiseId','terms','source','application','amountCents','sourceReference'].every(k=>same(data[k],row[k]));
  return e.action==='void_promise_match'&&data.matchSha256===row.event.sha256&&same(row.voided?.event,eventPin(e))&&e.actor===row.voided.actor&&e.createdAt===row.voided.createdAt&&
    data.reason===row.voided.reason&&data.sourceReference===row.voided.sourceReference;
}
export function validFulfillmentDetail(r){
  const p=r.promise,s=r.fulfillment;
  if(!s||!validFulfillment(s,p)||!['canMatchReceipt','canVoidMatch','canBrowseReceiptSources'].every(k=>typeof r[k]==='boolean')||
    (p.fulfillment?!same(s,p.fulfillment):s.items.length!==0))return false;
  return (!r.canMatchReceipt||r.canBrowseReceiptSources&&p.status==='active'&&s.remainingCents!=='0')&&(!r.canVoidMatch||s.items.some(m=>m.status==='recorded'))&&
    (!r.canVoid||s.matchedCents==='0');
}
export function promiseMatchCommand(detail,form,candidate){
  const p=detail.promise,head={expectedRevision:p.revision,expectedSha256:p.sha256};
  if(form.action==='void_promise_match'){
    const row=detail.fulfillment.items.find(m=>m.matchId===form.matchId);
    if(!detail.canVoidMatch||row?.status!=='recorded'||row.event.sha256!==form.matchSha256)throw Error('Select the retained promise match before correcting it.');
    return {action:form.action,...head,matchId:row.matchId,matchSha256:row.event.sha256,reason:collectionText(form.reason,500,'the correction reason'),sourceReference:collectionText(form.sourceReference,200,'the correction source')};
  }
  if(!detail.canMatchReceipt||!candidate||!eligible(candidate,candidate.source,p))throw Error('Choose an eligible application for this invoice and named payer.');
  if(detail.fulfillment.items.some(m=>m.status==='recorded'&&same(m.source,candidate.source)))throw Error('This application already has a retained match. Correct its earlier amount before recording a replacement.');
  const amountCents=dollarsToCents(form.amount.trim());
  if(!money(amountCents)||amountCents==='0'||BigInt(amountCents)>BigInt(detail.fulfillment.remainingCents)||BigInt(amountCents)>BigInt(candidate.availableCents))throw Error('Enter an amount within both the remaining promise and available receipt application.');
  return {action:'match_promise_receipt',...head,termsSha256:p.current.event.sha256,source:candidate.source,amountCents,sourceReference:collectionText(form.sourceReference,200,'the receipt match source')};
}
