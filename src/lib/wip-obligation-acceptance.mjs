import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,eventPin,same,validPin} from './collection-applications.mjs';
import {amendmentText,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {forecastText} from './wip-forecast.mjs';
import {obligationPath} from './wip-obligations.mjs';
import {policyPath} from './wip-policy.mjs';
import {assignmentsPath} from './wip-policy-assignment.mjs';
import {bridgePath,signedCents} from './wip-price-bridge.mjs';
import {dollarsToCents} from './supplement-format.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const acceptancePath=(job,day)=>'/v1/jobs/'+job.id+'/wip-workpaper/acceptances/'+day;
const pathPin=(v,p)=>validPin(v)&&v.apiPath===p+'/revisions/'+v.revision;
const validObligation=v=>typeof v?.code==='string'&&typeof v.title==='string'&&typeof v.description==='string'&&Array.isArray(v.workCodes)&&v.workCodes.every(code=>typeof code==='string');
const pricePin=(v,job,day)=>pathPin(v,bridgePath(job,day))&&signedCents(v.closingCents)&&digest(v.authoritySha256);
const policyPin=(v,j)=>validPin(v)&&v.apiPath===policyPath(j.branchId)+'/'+v.policyId+'/revisions/'+v.revision;
const unsigned=n=>signedCents(n)&&!n.startsWith('-');
export async function validAcceptanceEvent(e,j){
  if(!validPin(e)||e.jobId!==j.id||e.branchId!==j.branchId||e.customerId!==j.customerId||!validDueDate(e.cutoff)||e.financialEffect!=='none'||(e.revision===1?e.previousSha256!==null:!digest(e.previousSha256))||
    !pathPin(e.assignment,assignmentsPath(j)+'/'+e.cutoff)||!policyPin(e.policy,j)||!pathPin(e.obligations,obligationPath(j))||!validObligation(e.obligation)||!e.reference?.trim()||!e.reason?.trim()||
    !validBaseEvidence(e.evidence)||!e.actor||!Number.isFinite(Date.parse(e.createdAt)))return false;
  if(e.mode==='withdraw'){if(e.signer!==null||e.acceptedDate!==null||e.allocatedCents!==null)return false;}
  else if(e.mode!=='observed'||!e.signer?.trim()||!validDueDate(e.acceptedDate)||e.acceptedDate>e.cutoff)return false;
  if(e.allocatedCents===null){if(e.price!==null||e.allocationBasis!==null)return false;}
  else if(!unsigned(e.allocatedCents)||!pricePin(e.price,j,e.cutoff)||!e.allocationBasis?.trim())return false;
  if(e.action==='record_acceptance'){if(e.target!==null||e.decision!==null)return false;}
  else if(e.action!=='review_acceptance'||!validPin(e.target)||e.target.revision>=e.revision||!['verify','return'].includes(e.decision))return false;
  const {sha256,...body}=e;return await handoffReportHash(body)===sha256;
}
export async function validAcceptanceView(r,job,cutoff,edition){
  if(r?.jobId!==job.id||r.cutoff!==cutoff||r.financialEffect!=='none'||!Number.isSafeInteger(r.revision)||r.revision<0||(r.revision?!digest(r.sha256):r.sha256!==null)||
    !['ready','missing_assignment','not_applicable','restricted'].includes(r.status)||!Array.isArray(r.items)||!r.totals)return false;
  if(r.assignment!==null&&(!pathPin(r.assignment,assignmentsPath(job)+'/'+cutoff)||edition&&r.assignment.revision!==edition)||r.price!==null&&!pricePin(r.price,job,cutoff))return false;
  if(r.status==='ready'&&(!r.assignment||!policyPin(r.policy,job)||!pathPin(r.obligations,obligationPath(job))))return false;
  const seen=new Set();let allocated=0n;
  for(const i of r.items){
    if(!validObligation(i.obligation)||seen.has(i.obligation.code)||!['pending','accepted','restricted'].includes(i.status)||!['unallocated','verified','price_changed','restricted'].includes(i.allocationStatus)||
      typeof i.canRecord!=='boolean'||typeof i.canReview!=='boolean'||i.allocatedCents!==null&&!unsigned(i.allocatedCents))return false;
    for(const e of [i.active,i.pending])if(e&&(!await validAcceptanceEvent(e,job)||e.obligation.code!==i.obligation.code||e.obligations.sha256!==r.obligations.sha256))return false;
    if(i.active&&(i.active.action!=='review_acceptance'||i.active.decision!=='verify'||i.active.mode!=='observed'))return false;
    if(i.pending&&i.pending.action!=='record_acceptance'||i.status==='accepted'&&!i.active||i.allocationStatus==='verified'&&(i.allocatedCents===null||!i.active||i.active.allocatedCents!==i.allocatedCents||i.active.price?.authoritySha256!==r.price?.authoritySha256))return false;
    if(i.allocationStatus==='verified')allocated+=BigInt(i.allocatedCents);seen.add(i.obligation.code);
  }
  const t=r.totals;
  if(!Object.values(t).every(n=>n===null||signedCents(n)))return false;
  if(t.verifiedAllocatedCents!==null&&t.verifiedAllocatedCents!==String(allocated))return false;
  return t.unallocatedPriceCents===null||t.signedPriceCents!==null&&t.verifiedAllocatedCents!==null&&BigInt(t.signedPriceCents)-allocated===BigInt(t.unallocatedPriceCents);
}
export function acceptanceCommand(r,row,mode,d){
  const head={expectedRevision:r.revision,expectedSha256:r.sha256},reason=forecastText(d.reason,1000,'the acceptance reason');
  if(mode==='verify'||mode==='return'){
    if(!row.canReview||!row.pending)throw Error('Choose an acceptance observation awaiting independent review.');
    return {action:'review_acceptance',...head,targetId:row.pending.id,targetSha256:row.pending.sha256,decision:mode,reason};
  }
  if(!row.canRecord||!r.assignment||!['observed','withdraw'].includes(mode)||mode==='withdraw'&&!row.active)throw Error('Choose an obligation available for observation or withdrawal.');
  const observed=mode==='observed',date=observed?d.acceptedDate:null;
  if(observed&&(!validDueDate(date)||date>r.cutoff))throw Error('Use the actual customer acceptance date through this cutoff.');
  const allocation=observed&&d.allocate;if(allocation&&!r.price)throw Error('Save the signed price basis before recording a customer acceptance allocation.');
  const cents=allocation?dollarsToCents(d.amount.trim()):null;
  if(cents!==null&&(cents.length>15||BigInt(cents)>BigInt(r.price.closingCents)))throw Error('Enter an allocated amount within the approved signed price.');
  return {action:'record_acceptance',...head,assignmentRevision:r.assignment.revision,assignmentSha256:r.assignment.sha256,obligationCode:row.obligation.code,mode,signer:observed?amendmentText(d.signer,200,'the customer signer'):null,
    acceptedDate:date,reference:amendmentText(d.reference,160,'the acceptance source reference'),reason,evidence:signatureEvidence(d.evidence),allocatedCents:cents,
    priceRevision:allocation?r.price.revision:null,priceSha256:allocation?r.price.sha256:null,allocationBasis:allocation?forecastText(d.basis,1000,'the signed price allocation basis'):null};
}
