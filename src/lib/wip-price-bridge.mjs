import {amendmentText,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,eventPin,same,uid,validPin} from './collection-applications.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
import {centsToDollars,signedDollarsToCents} from './supplement-format.mjs';
import {validBasePin} from './wip-contract-facts.mjs';

export const changeRegister=job=>'/v1/jobs/'+job.id+'/wip-workpaper/signed-changes';
export const bridgePath=(job,cutoff)=>'/v1/jobs/'+job.id+'/wip-workpaper/price-bridges/'+cutoff;
export const signedCents=v=>typeof v==='string'&&/^(?:0|-?[1-9]\d*)$/.test(v);
const text=v=>typeof v==='string'&&Boolean(v.trim());
const time=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const scope=v=>['available','restricted'].includes(v);
const head=(v,job)=>validPin(v)&&v.jobId===job.id&&v.branchId===job.branchId&&v.customerId===job.customerId&&text(v.actor)&&time(v.createdAt)&&
  (v.revision===1?v.previousSha256===null:digest(v.previousSha256))&&v.financialEffect==='none';
async function verifiedHash(v){const {sha256,...body}=v;return digest(sha256)&&await handoffReportHash(body)===sha256;}
const para=(v,max,label)=>{const s=(v??'').replace(/\r\n?/g,'\n').trim();if(!s||s.length>max||/\p{Cc}/u.test(s.replaceAll('\n','')))throw Error('Enter '+label+' in up to '+max+' characters.');return s;};
export function changeDraft(e){
  const d=e?.data,amount=d?.amountCents;
  return {reference:d?.reference??'',signer:d?.signer??'',signedDate:d?.signedDate??'',effectiveDate:d?.effectiveDate??'',
    amount:amount?(amount.startsWith('-')?'-':'')+centsToDollars(amount.replace('-','')):'',description:d?.description??'',reason:'',evidence:{kind:'external_reference',reference:'',sha256:''}};
}
export function recordChange(base,prior,d,today){
  if(!base||!validDueDate(d.signedDate)||!validDueDate(d.effectiveDate)||d.signedDate>today||d.signedDate<base.signedDate||d.effectiveDate<base.signedDate)throw Error('Enter the actual signature date through today and an effective date within the signed contract.');
  const amountCents=signedDollarsToCents(d.amount.trim().replace(/^\+/,''));if(amountCents.replace('-','').length>15||!prior&&amountCents==='0')throw Error('Enter the signed change to the original price. A new change must have a nonzero amount.');
  return {action:'record_change',expectedRevision:prior?.revision??0,expectedSha256:prior?.sha256??null,baseRevision:base.revision,baseSha256:base.sha256,
    reference:amendmentText(d.reference,160,'the change reference'),signer:amendmentText(d.signer,160,'the customer signer'),signedDate:d.signedDate,effectiveDate:d.effectiveDate,amountCents,
    description:para(d.description,1000,'the signed change description'),evidence:signatureEvidence(d.evidence),reason:prior?amendmentText(d.reason,500,'the change revision reason'):null};
}
export const reviewChange=(prior,decision,reason)=>({action:'review_change',expectedRevision:prior.revision,expectedSha256:prior.sha256,decision,reason:para(reason,1000,'the review reason')});
export async function authenticSignedChange(e,job){
  if(!head(e,job)||!uid(e.changeId)||!validBasePin(e.base,job)||!e.data)return false;
  const d=e.data;if(!text(d.reference)||!text(d.signer)||!text(d.description)||!signedCents(d.amountCents)||!validDueDate(d.signedDate)||!validDueDate(d.effectiveDate)||!validBaseEvidence(d.evidence))return false;
  if(e.action==='record_change'){if(e.status!=='pending'||e.review!==null)return false;}
  else if(e.action!=='review_change'||!e.review||!['verify','return'].includes(e.review.decision)||!text(e.review.reason)||!validPin(e.review.proposed)||
    e.review.proposed.sha256!==e.previousSha256||e.review.proposed.revision!==e.revision-1||e.status!==(e.review.decision==='verify'?'verified':'returned'))return false;
  return verifiedHash(e);
}
export async function validChangePage(r,job,after){
  if(!r||!scope(r.scope)||typeof r.canRecord!=='boolean'||(r.base!==null&&!validBasePin(r.base,job))||!Array.isArray(r.items)||r.items.length>25)return false;
  let last=after;for(const e of r.items){if(!await authenticSignedChange(e,job)||last&&last>=e.changeId)return false;last=e.changeId;}
  return r.nextAfterId===null||r.items.length>0&&r.nextAfterId===last;
}
export function validBridgeSource(s,job){
  if(!validPin(s)||!uid(s.changeId)||s.jobId!==job.id||s.customerId!==job.customerId||!text(s.reference)||!signedCents(s.amountCents)||!digest(s.instrumentSha256)||
    !digest(s.baseSha256)||!validDueDate(s.signedDate)||!validDueDate(s.effectiveDate)||!time(s.verifiedAt))return false;
  if(s.sourceKind==='job_signed_change')return s.apiPath===changeRegister(job)+'/'+s.changeId+'/revisions/'+s.revision;
  return s.sourceKind==='claim_amendment'&&uid(s.claimId)&&s.apiPath==='/v1/jobs/'+job.id+'/wip-workpaper/claim-price-authorities/'+s.changeId+'/'+s.sha256;
}
export async function authenticPreview(p,job){
  if(!p||!validBasePin(p.base,job)||!validPin(p.assignment)||p.openingCents!==p.base.originalAmountCents||!signedCents(p.changeTotalCents)||!signedCents(p.closingCents)||
    !Array.isArray(p.changes)||!scope(p.claimScope)||!scope(p.jobScope)||!Array.isArray(p.conflicts)||!Array.isArray(p.excludedDuplicates)||!Array.isArray(p.otherBaseSources)||
    !p.otherBaseSources.every(s=>validBridgeSource(s,job)&&s.baseSha256!==p.base.sha256))return false;
  const seen=new Set();let total=0n;
  for(const s of p.changes){if(!validBridgeSource(s,job)||s.baseSha256!==p.base.sha256||seen.has(s.instrumentSha256))return false;seen.add(s.instrumentSha256);total+=BigInt(s.amountCents);}
  return total.toString()===p.changeTotalCents&&(BigInt(p.openingCents)+total).toString()===p.closingCents&&await verifiedHash(p);
}
export async function authenticBridge(e,job,cutoff){
  return head(e,job)&&e.action==='save_price_bridge'&&e.cutoff===cutoff&&await authenticPreview(e.data,job)&&await verifiedHash(e);
}
export function bridgeCommand(r,reason){
  if(!r.canSave||!r.assignment||!r.preview||r.preview.conflicts.length||!same(eventPin(r.assignment),eventPin(r.preview.assignment)))throw Error('Refresh the assigned cutoff and resolve conflicting signed evidence before saving.');
  return {action:'save_price_bridge',expectedRevision:r.revision,expectedSha256:r.sha256,assignmentRevision:r.assignment.revision,assignmentSha256:r.assignment.sha256,
    previewSha256:r.preview.sha256,reason:r.revision?amendmentText(reason,500,'the price bridge revision reason'):null};
}
