import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,eventPin,same,validPin} from './collection-applications.mjs';
import {signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {rawEarned} from './wip-earned-work-measurement.mjs';
import {classPath} from './wip-cost-classification.mjs';
import {adjustmentsPath} from './wip-cost-adjustments.mjs';
import {progressBps} from './wip-forecast-cost-basis.mjs';
import {forecastText} from './wip-forecast.mjs';
import {marginHead,marginPointValid} from './wip-margin-movement.mjs';
import {policyPath} from './wip-policy.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const ceilingDecisions={apply_contract_ceiling:'Apply signed contract ceiling',revise_forecast:'Require a revised forecast'};
const at=(p,path)=>validPin(p)&&p.apiPath===path+'/revisions/'+p.revision;
const hasHash=async v=>{const {sha256,...body}=v;return await handoffReportHash(body)===sha256;};
export async function validCeilingBasis(v,j,day){
  const p=v?.position;
  if(!p||!marginPointValid(p,j,day,p.price?.revision,p.forecast?.revision)||!at(v.classification,classPath(j,day))||v.adjustment!==null&&!at(v.adjustment,adjustmentsPath(j,day))||
    !validPin(v.policy)||v.policy.apiPath!==policyPath(j.branchId)+'/'+v.policy.policyId+'/revisions/'+v.policy.revision||
    ![v.eligibleActualCents,v.eligibleForecastCents,v.rawEarnedCents,v.excessActualCents,v.excessEarnedCents,v.ceilingCents].every(signedCents))return false;
  const a=BigInt(v.eligibleActualCents),d=BigInt(v.eligibleForecastCents),price=BigInt(p.priceCents);
  return d>0n&&a>d&&price>=0n&&v.ceilingCents===p.priceCents&&v.excessActualCents===String(a-d)&&v.rawProgressBasisPoints===progressBps(a,d)&&
    rawEarned(price,a,d)===v.rawEarnedCents&&v.excessEarnedCents===String(BigInt(v.rawEarnedCents)-price)&&await hasHash(v);
}
export async function validCeilingEvent(e,j,day){
  return validPin(e)&&e.jobId===j.id&&e.branchId===j.branchId&&e.customerId===j.customerId&&e.cutoff===day&&e.financialEffect==='none'&&
    (e.revision===1?e.previousSha256===null:digest(e.previousSha256))&&e.action==='decide_ceiling'&&Object.hasOwn(ceilingDecisions,e.decision)&&
    validDueDate(e.decisionDate)&&e.decisionDate>=day&&!!e.reason?.trim()&&!!e.actor&&Number.isFinite(Date.parse(e.createdAt))&&validBaseEvidence(e.evidence)&&await validCeilingBasis(e.data,j,day)&&await hasHash(e);
}
export async function validCeilingView(r,j,day){
  if(!marginHead(r,j,day)||!Array.isArray(r.items)||typeof r.canDecide!=='boolean'||!['available','within_ceiling','unusable_basis','missing_basis','incompatible_basis','restricted'].includes(r.candidateState))return false;
  if(r.candidateState==='available'?!await validCeilingBasis(r.candidate,j,day):r.candidate!==null||r.canDecide)return false;
  const revisions=new Set();
  for(const e of r.items){if(!await validCeilingEvent(e,j,day)||revisions.has(e.revision)||e.revision>r.revision)return false;revisions.add(e.revision);}
  return r.current===null||!!r.candidate&&r.candidate.sha256===r.current.data?.sha256&&r.items.some(e=>same(eventPin(e),eventPin(r.current)));
}
export function ceilingCommand(r,d,today){
  if(!r.canDecide||!r.candidate||!Object.hasOwn(ceilingDecisions,d.decision)||!validDueDate(d.date)||d.date<r.cutoff||d.date>today)
    throw Error('Choose a ceiling decision and its actual date from the cutoff through today.');
  return {action:'decide_ceiling',expectedRevision:r.revision,expectedSha256:r.sha256,candidateSha256:r.candidate.sha256,decision:d.decision,decisionDate:d.date,
    reason:forecastText(d.reason,1000,'the controller decision reason'),evidence:signatureEvidence(d.evidence)};
}
