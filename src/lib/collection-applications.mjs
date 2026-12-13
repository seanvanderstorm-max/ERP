import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionText,collectionEvidence,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
import {dollarsToCents} from './supplement-format.mjs';

export const payerRoles={carrier:'Carrier',homeowner:'Homeowner',other:'Other'};
export const applicationFields=['sourceSystem','accountReference','invoiceReference','invoiceDate','invoiceCents','receiptReference','receiptTrace','receiptDate','receiptCents','payerRole','payerName','applicationReference','applicationDate','appliedCents'];
export const money=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
export const uid=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
export const digest=v=>typeof v==='string'&&/^[a-f\d]{64}$/.test(v);
export const eventPin=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
export const validPin=v=>v&&uid(v.id)&&Number.isSafeInteger(v.revision)&&v.revision>0&&digest(v.sha256);
export const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const text=(v,max)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v);
const stamp=v=>v&&validPin(v.event)&&typeof v.actor==='string'&&Boolean(v.actor.trim())&&Number.isFinite(Date.parse(v.createdAt));
const textKeys=['sourceSystem','accountReference','invoiceReference','receiptReference','receiptTrace','payerName','applicationReference'];
export function canReadApplications(ctx){return ['jobs:read','claims:read','claim-collections:read','billing:read','cash:read'].every(g=>ctx.grants.includes(g));}
export function canReadJobApplications(ctx){return ['jobs:read','claim-collections:read','billing:read','cash:read'].every(g=>ctx.grants.includes(g));}
export function validApplicationFacts(v){
  return v&&textKeys.every(k=>text(v[k],200))&&Object.hasOwn(payerRoles,v.payerRole)&&['invoiceDate','receiptDate','applicationDate'].every(k=>validDueDate(v[k]))&&
    v.applicationDate>=v.invoiceDate&&v.applicationDate>=v.receiptDate&&['invoiceCents','receiptCents','appliedCents'].every(k=>money(v[k])&&v[k]!=='0')&&
    BigInt(v.appliedCents)<=BigInt(v.receiptCents)&&BigInt(v.appliedCents)<=BigInt(v.invoiceCents);
}
export function applicationSource(v){
  if(v?.kind==='external')return uid(v.sourceId)&&digest(v.reviewSha256);
  return v?.kind==='roofus'&&['applicationId','applicationVersionId','invoiceId','invoiceVersionId','receiptId','receiptVersionId'].every(k=>uid(v[k]));
}
export const candidateKey=c=>c.source.kind==='external'?c.source.sourceId:c.source.applicationId+':'+c.source.invoiceId;
export function validSourceOrigin(v,source){return v.bankClearanceVerified===false&&v.sourceStatus===(source.kind==='external'?'externally_recorded':'accepted_preparation');}
export function validApplicationCandidates(r,kind,after,payerRole='carrier'){
  if(!Array.isArray(r?.items)||r.items.length>25||!(r.nextCursor===null||typeof r.nextCursor==='string'&&r.nextCursor&&r.nextCursor!==after&&r.items.length>0))return false;
  const seen=new Set();
  return r.items.every(c=>{
    if(!validApplicationFacts(c)||!applicationSource(c.source)||c.source.kind!==kind||!validSourceOrigin(c,c.source)||c.payerRole!==payerRole||!money(c.matchedCents)||!money(c.availableCents)||
      (c.availabilityIssue?typeof c.availabilityIssue!=='string'||c.availableCents!=='0':BigInt(c.matchedCents)+BigInt(c.availableCents)>BigInt(c.appliedCents))||seen.has(candidateKey(c)))return false;
    seen.add(candidateKey(c));return true;
  });
}
export function externalRecordCommand(form,today){
  const body=Object.fromEntries(textKeys.map(k=>[k,collectionText(form[k],200,k.replace(/([A-Z])/g,' $1').toLowerCase())]));
  for(const k of ['invoice','receipt','application'])body[k+'Date']=form[k+'Date'];
  for(const k of ['invoice','receipt','applied'])body[k+'Cents']=dollarsToCents(form[k].trim());
  body.payerRole=form.payerRole;
  if(!validApplicationFacts(body)||body.applicationDate>today)throw Error('Enter the actual dates and positive amounts. The application must fit both the receipt and invoice and be dated on or after both.');
  return {action:'record',...body,evidence:collectionEvidence(form.evidence)};
}
export function validExternalEvent(e,claim){
  if(!e||e.jobId!==claim.jobId||e.branchId!==claim.branchId||!uid(e.customerId)||!uid(e.sourceId)||!validPin(e)||!Number.isFinite(Date.parse(e.createdAt))||
    typeof e.actor!=='string'||!e.actor.trim()||e.financialEffect!=='none')return false;
  return e.action==='record'?e.revision===1&&e.id===e.sourceId&&e.previousSha256===null&&validApplicationFacts(e.data)&&validCollectionEvidence(e.data.evidence):
    ['verify','return','void'].includes(e.action)&&e.revision>1&&digest(e.previousSha256)&&text(e.data?.reason,500);
}
export function validExternalItem(s,claim){
  if(!s||s.jobId!==claim.jobId||s.branchId!==claim.branchId||!uid(s.sourceId)||!uid(s.customerId)||typeof s.canReview!=='boolean'||typeof s.canVoid!=='boolean'||!digest(s.sha256)||
    !stamp(s.record)||s.record.event.id!==s.sourceId||s.record.event.revision!==1||!validApplicationFacts(s.record)||!validCollectionEvidence(s.record.evidence))return false;
  const r=s.review,v=s.voided;
  if(s.status==='awaiting_review')return r===null&&v===null&&s.revision===1&&s.sha256===s.record.event.sha256&&!s.canVoid;
  if(!stamp(r)||r.actor===s.record.actor||!text(r.reason,500)||r.event.revision!==2||s.canReview)return false;
  if(s.status==='voided')return r.action==='verify'&&stamp(v)&&text(v.reason,500)&&v.event.revision===3&&s.revision===3&&s.sha256===v.event.sha256&&!s.canVoid;
  return s.revision===2&&s.sha256===r.event.sha256&&v===null&&(s.status==='verified'&&r.action==='verify'||s.status==='returned'&&r.action==='return'&&!s.canVoid);
}
export function validExternalPage(r,claim,after){
  if(!Array.isArray(r?.items)||r.items.length>25||typeof r.canRecord!=='boolean')return false;
  let prior=after;for(const i of r.items){if(!validExternalItem(i,claim)||prior&&i.sourceId<=prior)return false;prior=i.sourceId;}
  return r.nextAfterId===null||r.items.length>0&&r.nextAfterId===prior;
}
export function validExternalDetail(r,claim,sourceId){
  if(!validExternalItem(r?.item,claim)||r.item.sourceId!==sourceId||!Array.isArray(r.events)||r.events.length!==r.item.revision)return false;
  const item=r.item;
  for(const [i,e] of r.events.entries()){
    if(!validExternalEvent(e,claim)||e.sourceId!==sourceId||e.customerId!==item.customerId||e.revision!==i+1||e.previousSha256!==(i?r.events[i-1].sha256:null))return false;
    const retained=i===0?item.record:i===1?item.review:item.voided;
    if(!retained||!same(retained.event,eventPin(e))||retained.actor!==e.actor||retained.createdAt!==e.createdAt||Object.keys(e.data).some(k=>!same(e.data[k],retained[k]))||
      i>0&&retained.action!==undefined&&retained.action!==e.action)return false;
  }
  return r.events.at(-1).sha256===item.sha256;
}
