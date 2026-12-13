import {digest,eventPin,money,payerRoles,same,uid,validPin} from './collection-applications.mjs';
import {collectionEvidence,collectionText,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {dollarsToCents} from './supplement-format.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
import {validDisputeFollowups,validFollowupEvent} from './collection-dispute-followup.mjs';
import {lastDisputeEvent,validResolutionEvent,validResolutionState} from './collection-dispute-resolution.mjs';

const single=(v,length=200)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=length&&!/\p{Cc}/u.test(v);
const paragraph=(v,length)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=length&&!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(v);
const positive=v=>money(v)&&v!=='0';
const scoped=(v,j)=>v?.jobId===j.id&&v.branchId===j.branchId&&v.customerId===j.customerId;
const stamp=v=>validPin(v?.event)&&single(v.actor,300)&&Number.isFinite(Date.parse(v.createdAt));
const portion=p=>p&&Object.hasOwn(payerRoles,p.payerRole)&&single(p.payerName)&&positive(p.assignedCents)&&money(p.outstandingCents)&&BigInt(p.outstandingCents)<=BigInt(p.assignedCents);
const commonInvoice=v=>v&&single(v.sourceSystem)&&single(v.accountReference)&&single(v.invoiceReference)&&validDueDate(v.invoiceDate)&&positive(v.invoiceCents);
const normalized=v=>v.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
export function disputeReason(raw){const reason=raw.replace(/\r\n/g,'\n').trim();if(!paragraph(reason,1000))throw Error('Enter the sourced reason in up to 1,000 characters.');return reason;}
export const readDisputes=ctx=>['jobs:read','billing:read','claim-collections:read'].every(g=>ctx.grants.includes(g));
export const blankSourceEvidence=()=>({kind:'external_reference',reference:'',sha256:''});
export const blankPortion=()=>({payerRole:'',payerName:'',assigned:'',outstanding:''});
export const nativeInvoice=s=>s?.kind==='roofus'&&uid(s.invoiceId)&&uid(s.invoiceVersionId);
const validInvoiceSource=v=>nativeInvoice(v)||v?.kind==='external'&&commonInvoice(v);
export const retainedPayer=p=>portion(p)&&Number.isSafeInteger(p.payerIndex)&&p.payerIndex>=0&&p.payerIndex<50;
export const retainedInvoice=v=>commonInvoice(v)&&validInvoiceSource(v.source)&&validPin(v.review)&&uid(v.sourceId)&&validDueDate(v.balanceAsOf)&&v.balanceAsOf>=v.invoiceDate&&
  v.sourceStatus===(v.source.kind==='roofus'?'accepted_preparation':'externally_recorded');
function validPortions(portions,face){
  if(!Array.isArray(portions)||!portions.length||portions.length>50)return false;
  const names=new Set();let assigned=0n;
  for(const p of portions){if(!portion(p))return false;const k=JSON.stringify([p.payerRole,normalized(p.payerName)]);if(names.has(k))return false;names.add(k);assigned+=BigInt(p.assignedCents);}
  return assigned<=BigInt(face);
}
export function invoiceRecordCommand(draft,selected,today){
  let source;
  if(draft.kind==='external'){
    source={kind:'external',sourceSystem:collectionText(draft.sourceSystem,200,'the accounting system'),accountReference:collectionText(draft.accountReference,200,'the accounting account'),
      invoiceReference:collectionText(draft.invoiceReference,200,'the invoice reference'),invoiceDate:draft.invoiceDate,invoiceCents:dollarsToCents(draft.invoice.trim())};
  }else if(draft.kind==='roofus'&&nativeInvoice(selected?.source))source=selected.source;
  else throw Error('Choose a saved RoofUs invoice for this job.');
  const facts=source.kind==='external'?source:selected;
  if(!commonInvoice(facts)||!validDueDate(draft.balanceAsOf)||draft.balanceAsOf<facts.invoiceDate||draft.balanceAsOf>today)throw Error('Enter a positive invoice amount and a balance date from the invoice date through today.');
  const portions=draft.portions.map(p=>({payerRole:p.payerRole,payerName:collectionText(p.payerName,200,'the named payer'),assignedCents:dollarsToCents(p.assigned.trim()),outstandingCents:dollarsToCents(p.outstanding.trim())}));
  if(!validPortions(portions,facts.invoiceCents))throw Error('Enter distinct named payers. Their assigned portions must fit the invoice and each outstanding balance must fit its assigned portion.');
  return {action:'record',source,balanceAsOf:draft.balanceAsOf,portions,sourceReference:collectionText(draft.sourceReference,200,'the invoice balance source'),evidence:collectionEvidence(draft.evidence)};
}
export function openDisputeCommand(item,draft,today){
  const p=item?.portionBalances.find(p=>String(p.payerIndex)===draft.payerIndex),amountCents=dollarsToCents(draft.amount.trim());
  if(item?.status!=='verified'||!p||!positive(amountCents)||BigInt(amountCents)>BigInt(p.availableCents))throw Error('Choose a verified payer and enter a positive dispute amount within that payer’s available balance.');
  if(!validDueDate(draft.disputedDate)||draft.disputedDate<item.record.invoiceDate||draft.disputedDate>today)throw Error('Enter the actual dispute date from the invoice date through today.');
  const reason=disputeReason(draft.reason);
  return {action:'open',invoiceSourceId:item.sourceId,invoiceSha256:item.review.event.sha256,payerIndex:p.payerIndex,amountCents,disputedDate:draft.disputedDate,reason,evidence:collectionEvidence(draft.evidence)};
}
export function validJobCollectionPage(r,key,after,test){
  if(!Array.isArray(r?.items)||r.items.length>25)return false;let prior=after;
  for(const item of r.items){const id=key(item);if(!uid(id)||prior&&id<=prior||!test(item))return false;prior=id;}
  return r.nextAfterId===null||r.items.length>0&&r.nextAfterId===prior;
}
export function validNativeInvoicePage(r,after){return validJobCollectionPage(r,i=>i?.source?.invoiceId,after,i=>nativeInvoice(i.source)&&commonInvoice(i)&&i.sourceStatus==='accepted_preparation');}
function validInvoiceRecord(v){
  return commonInvoice(v)&&validInvoiceSource(v.source)&&v.sourceStatus===(v.source.kind==='roofus'?'accepted_preparation':'externally_recorded')&&
    (v.source.kind==='roofus'||['sourceSystem','accountReference','invoiceReference','invoiceDate','invoiceCents'].every(k=>v[k]===v.source[k]))&&
    validDueDate(v.balanceAsOf)&&v.balanceAsOf>=v.invoiceDate&&validPortions(v.portions,v.invoiceCents)&&single(v.sourceReference)&&validCollectionEvidence(v.evidence);
}
export function validInvoiceItem(item,job){
  const r=item?.record;if(!scoped(item,job)||!uid(item.sourceId)||!digest(item.sha256)||typeof item.canReview!=='boolean'||typeof item.canVoid!=='boolean'||
    !stamp(r)||r.event.id!==item.sourceId||r.event.revision!==1||!validInvoiceRecord(r)||!Array.isArray(item.portionBalances)||item.portionBalances.length!==r.portions.length)return false;
  if(typeof item.sourceCurrent!=='boolean'||!item.sourceCurrent&&r.source.kind!=='roofus')return false;
  let assigned=0n;
  for(const [index,p] of item.portionBalances.entries()){
    if(p.payerIndex!==index||!['payerRole','payerName','assignedCents','outstandingCents'].every(k=>p[k]===r.portions[index][k])||!money(p.disputedCents)||!money(p.availableCents))return false;
    assigned+=BigInt(p.assignedCents);
    if(BigInt(p.disputedCents)>BigInt(p.outstandingCents)||BigInt(p.availableCents)!==(item.status==='verified'&&item.sourceCurrent?BigInt(p.outstandingCents)-BigInt(p.disputedCents):0n))return false;
  }
  if(item.unassignedCents!==String(BigInt(r.invoiceCents)-assigned))return false;
  if(item.status==='awaiting_review')return item.revision===1&&item.sha256===r.event.sha256&&item.review===null&&item.voided===null&&!item.canVoid;
  const review=item.review;if(!stamp(review)||review.event.revision!==2||!single(review.reason,500)||r.actor===review.actor||item.canReview)return false;
  const v=item.voided;
  if(item.status==='voided')return review.action==='verify'&&stamp(v)&&single(v.reason,500)&&item.revision===v.event.revision&&item.sha256===v.event.sha256&&!item.canVoid;
  return (item.status==='verified'&&review.action==='verify'||item.status==='returned'&&review.action==='return'&&!item.canVoid)&&v===null&&item.revision===2&&review.event.sha256===item.sha256;
}
export function validInvoicePage(r,job,after){return typeof r?.canRecord==='boolean'&&validJobCollectionPage(r,i=>i?.sourceId,after,i=>validInvoiceItem(i,job));}
export function validDispute(d,j){
  if(!scoped(d,j)||!uid(d.disputeId)||!digest(d.sha256)||!stamp(d.opened)||d.opened.event.id!==d.disputeId||d.opened.event.revision!==1||d.financialEffect!=='none'||
    !retainedInvoice(d.invoice)||!retainedPayer(d.payer)||!positive(d.amountCents)||BigInt(d.amountCents)>BigInt(d.payer.outstandingCents)||
    !validDueDate(d.disputedDate)||d.disputedDate<d.invoice.invoiceDate||!paragraph(d.reason,1000)||!validCollectionEvidence(d.evidence))return false;
  if(!validDisputeFollowups(d)||!validResolutionState(d.resolution,d))return false;
  if(d.status==='voided')return !d.followups&&stamp(d.voided)&&single(d.voided.sourceReference)&&paragraph(d.voided.reason,1000)&&d.sha256===d.voided.event.sha256&&d.revision===d.voided.event.revision;
  const head=lastDisputeEvent(d);
  return (d.status==='open'||d.status==='resolved'&&d.resolution?.remainingCents==='0')&&d.revision===head.revision&&d.sha256===head.sha256;
}
export function validDisputePage(r,job,after){return typeof r?.canOpen==='boolean'&&validJobCollectionPage(r,i=>i?.disputeId,after,i=>validDispute(i,job));}
export function validCollectionHistory(events,snapshot,key,job){
  if(!Array.isArray(events)||events.length!==snapshot.revision)return false;
  for(const [index,e] of events.entries()){
    if(!validPin(e)||!scoped(e,job)||e[key]!==snapshot[key]||e.revision!==index+1||e.previousSha256!==(index?events[index-1].sha256:null)||!single(e.actor,300)||!Number.isFinite(Date.parse(e.createdAt))||e.financialEffect!=='none')return false;
    if(key==='sourceId'){
      const target=index===0?snapshot.record:index===1?snapshot.review:snapshot.voided;
      if(!target||!same(target.event,eventPin(e))||e.actor!==target.actor||e.createdAt!==target.createdAt||!Object.keys(e.data).every(k=>same(target[k],e.data[k])))return false;
    }else{
      if(e.action==='assign_followup'){if(!validFollowupEvent(e,snapshot))return false;continue;}
      if(['record_resolution','reopen_resolution'].includes(e.action)){if(!validResolutionEvent(e,snapshot))return false;continue;}
      const target=index===0?snapshot.opened:snapshot.voided;
      if(!target||e.actor!==target.actor||e.createdAt!==target.createdAt||!same(target.event,eventPin(e))||e.action!==(index===0?'open':'void'))return false;
      const source=index===0?snapshot:target;
      if(!['reason',...(index===0?['invoice','payer','amountCents','disputedDate','evidence']:['sourceReference'])].every(k=>same(source[k],e.data[k])))return false;
    }
  }
  return events.at(-1).sha256===snapshot.sha256;
}
export async function verifyCollectionEvidenceHistory(events){
  for(const {sha256,...event} of events)if(await handoffReportHash(event)!==sha256)return false;
  return true;
}
