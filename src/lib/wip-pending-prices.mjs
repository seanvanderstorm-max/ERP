import {validDueDate} from './claim-worksheet-questions.mjs';
import {amendmentText,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {digest,uid,validPin} from './collection-applications.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
import {centsToDollars,signedDollarsToCents} from './supplement-format.mjs';
import {bridgePath,changeRegister,signedCents} from './wip-price-bridge.mjs';

export const pendingPath=job=>'/v1/jobs/'+job.id+'/wip-workpaper/pending-changes';
export const pendingKinds={pending_supplement:'Pending supplement',disputed_change:'Disputed change'};
export const pendingSources={...pendingKinds,unsigned_customer_change:'Unsigned customer change',direct_pending_supplement:'Job supplement observation',signed_change_awaiting_review:'Signed change awaiting review'};
export const pendingDisposition={withdrawn:'Withdrawn',settled:'Settled',declined:'Declined'};
const txt=v=>typeof v==='string'&&!!v.trim(),available=v=>['available','restricted'].includes(v);
const multiline=(v,max,label)=>{const s=v.trim().replace(/\r\n?/g,'\n');if(!s||s.length>max||/\p{Cc}/u.test(s.replaceAll('\n','')))throw Error('Enter '+label+' in up to '+max+' characters.');return s;};
export function pendingDraft(e){
  const d=e?.data,amt=d?.amountCents;return {kind:d?.kind??'pending_supplement',reference:d?.reference??'',sourceParty:d?.sourceParty??'',observedDate:d?.observedDate??'',
    amount:amt!=null?(amt.startsWith('-')?'-':'')+centsToDollars(amt.replace('-','')):'',description:d?.description??'',reason:'',evidence:{kind:'external_reference',reference:'',sha256:''}};
}
export function pendingCommand(e,d,today){
  if(!Object.hasOwn(pendingKinds,d.kind)||!validDueDate(d.observedDate)||d.observedDate>today||e&&d.observedDate<(e.resolution?.resolvedDate??e.data.observedDate))throw Error('Enter the actual observation date in chronological order through today and select a pending change type.');
  const amountCents=d.amount.trim()?signedDollarsToCents(d.amount.trim().replace(/^\+/,'')):null;if(amountCents!==null&&amountCents.replace('-','').length>15)throw Error('Enter a potential change amount with up to 15 digits in cents.');
  return {action:'record_pending_change',expectedRevision:e?.revision??0,expectedSha256:e?.sha256??null,kind:d.kind,reference:amendmentText(d.reference,160,'the change reference'),
    sourceParty:amendmentText(d.sourceParty,200,'the source party'),observedDate:d.observedDate,amountCents,description:multiline(d.description,1000,'the pending change description'),
    evidence:signatureEvidence(d.evidence),reason:e?amendmentText(d.reason,500,'the revision reason'):null};
}
export function closePending(e,d,today){
  if(e.status!=='open'||!Object.hasOwn(pendingDisposition,d.disposition)||!validDueDate(d.resolvedDate)||d.resolvedDate<e.data.observedDate||d.resolvedDate>today)throw Error('Choose a sourced disposition and an actual resolution date between the observation and today.');
  return {action:'close_pending_change',expectedRevision:e.revision,expectedSha256:e.sha256,disposition:d.disposition,resolvedDate:d.resolvedDate,reason:multiline(d.reason,1000,'the resolution reason'),evidence:signatureEvidence(d.evidence)};
}
export async function authenticPending(e,job){
  if(!validPin(e)||!uid(e.changeId)||e.jobId!==job.id||e.branchId!==job.branchId||e.customerId!==job.customerId||!txt(e.actor)||!Number.isFinite(Date.parse(e.createdAt))||e.financialEffect!=='none'||
    (e.revision===1?e.previousSha256!==null:!digest(e.previousSha256)))return false;
  const d=e.data;if(!d||!Object.hasOwn(pendingKinds,d.kind)||!txt(d.reference)||!txt(d.sourceParty)||!validDueDate(d.observedDate)||d.amountCents!==null&&!signedCents(d.amountCents)||
    !txt(d.description)||!validBaseEvidence(d.evidence))return false;
  if(e.action==='record_pending_change'){if(e.status!=='open'||e.resolution!==null)return false;}
  else {const v=e.resolution;if(e.action!=='close_pending_change'||e.status!=='closed'||!v||!Object.hasOwn(pendingDisposition,v.disposition)||!validDueDate(v.resolvedDate)||
    v.resolvedDate<d.observedDate||!txt(v.reason)||!validBaseEvidence(v.evidence))return false;}
  const {sha256,...facts}=e;return await handoffReportHash(facts)===sha256;
}
export async function pendingPage(r,job,after){
  if(r?.financialEffect!=='none'||!available(r.scope)||typeof r.canRecord!=='boolean'||!Array.isArray(r.items)||r.items.length>25)return false;
  let last=after;for(const e of r.items){if(!await authenticPending(e,job)||last&&last>=e.changeId)return false;last=e.changeId;}
  return r.nextAfterId===null||!!r.items.length&&r.nextAfterId===last;
}
export function validPotentialSource(row,job,cutoff){
  if(!row||!Object.hasOwn(pendingSources,row.sourceKind)||!uid(row.id)||row.jobId!==job.id||row.customerId!==job.customerId||!txt(row.reference)||!txt(row.status)||
    !validDueDate(row.asOfDate)||row.asOfDate>cutoff||!digest(row.sha256)||!Number.isSafeInteger(row.revision)||row.revision<1||row.amountCents!==null&&!signedCents(row.amountCents))return false;
  if(row.sourceKind==='pending_supplement'||row.sourceKind==='unsigned_customer_change')return uid(row.claimId)&&Number.isSafeInteger(row.decisionRevision)&&row.decisionRevision>=0&&
    row.apiPath==='/v1/jobs/'+job.id+'/wip-workpaper/claim-pending-sources/'+[row.sourceKind,row.id,row.revision,row.decisionRevision,row.sha256].join('/');
  const path=row.sourceKind==='signed_change_awaiting_review'?changeRegister(job):pendingPath(job);
  return row.apiPath===path+'/'+(row.changeId??row.id)+'/revisions/'+row.revision;
}
export function validPendingComparison(r,job,cutoff){
  if(r?.jobId!==job.id||r.cutoff!==cutoff||!available(r.claimScope)||!available(r.jobScope)||r.financialEffect!=='none'||!Array.isArray(r.items)||!r.items.every(v=>validPotentialSource(v,job,cutoff)))return false;
  const a=r.accepted;if(a===null)return true;
  return validPin(a)&&[a.openingCents,a.changeTotalCents,a.closingCents].every(signedCents)&&BigInt(a.openingCents)+BigInt(a.changeTotalCents)===BigInt(a.closingCents)&&a.apiPath===bridgePath(job,cutoff)+'/revisions/'+a.revision;
}
export async function verifyPendingClaimProof(row,r){
  if(!r?.evidence||!r.source)return false;
  const {sha256,apiPath,...data}=r.source;
  return sha256===row.sha256&&apiPath===row.apiPath&&await handoffReportHash({data,evidence:r.evidence})===sha256;
}
