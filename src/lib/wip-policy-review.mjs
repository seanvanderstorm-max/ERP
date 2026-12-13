import {authenticPolicy,policyPath} from './wip-policy.mjs';
import {eventPin,same,validPin} from './collection-applications.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const reviewStates={proposed:'Proposed',approved:'Approved',returned:'Returned',not_effective:'Not yet effective',expired:'Expired',superseded:'Superseded'};
export const policyEditionPin=p=>({...eventPin(p),apiPath:policyPath(p.branchId)+'/'+p.policyId+'/revisions/'+p.revision});
const reason=v=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=1000&&!/\p{Cc}/u.test(v.replaceAll('\n',''));
export async function authenticPolicyReview(v,p){
  if(!validPin(v)||v.revision!==1||v.branchId!==p.branchId||v.policyId!==p.policyId||!same(v.policy,policyEditionPin(p))||
    !['approve','return'].includes(v.decision)||v.action!=='review_policy'||v.financialEffect!=='none'||!reason(v.reason)||
    typeof v.actor!=='string'||!v.actor.trim()||v.actor===p.actor||!Number.isFinite(Date.parse(v.createdAt)))return false;
  const {sha256,...facts}=v;return await handoffReportHash(facts)===sha256;
}
export async function validReviewReport(r,latest,requested,day,subject){
  if(!r||r.financialEffect!=='none'||r.branchId!==latest.branchId||r.policyId!==latest.policyId||!validDueDate(r.asOfDate)||day&&r.asOfDate!==day||
    !validDueDate(r.today)||typeof r.canReview!=='boolean'||typeof r.canApprove!=='boolean'||r.canApprove&&!r.canReview||
    !same(r.latestPolicy,policyEditionPin(latest)))return false;
  const s=r.selected,p=s?.policy,review=s?.review,eff=r.effective;
  if(!await authenticPolicy(p,latest.branchId,latest.policyId)||p.revision!==(requested??latest.revision)||p.revision>latest.revision||
    p.revision===latest.revision&&p.sha256!==latest.sha256||review!==null&&!await authenticPolicyReview(review,p)||
    !Object.hasOwn(reviewStates,s.status)||typeof s.eligibleForCutoff!=='boolean')return false;
  if(eff!==null){
    const current=eff?.policy;
    if(!await authenticPolicy(current,latest.branchId,latest.policyId)||!await authenticPolicyReview(eff.review,current)||eff.review.decision!=='approve'||
      current.revision>latest.revision||current.data.effectiveDate>r.asOfDate||current.data.reviewDate<r.asOfDate)return false;
    if(current.revision===p.revision&&(!review||current.sha256!==p.sha256||eff.review.sha256!==review.sha256))return false;
  }
  const isEffective=eff?.policy.sha256===p.sha256;
  if(s.eligibleForCutoff!==isEffective||(s.status==='approved')!==isEffective||review===null&&s.status!=='proposed'||review?.decision==='return'&&s.status!=='returned'||
    review?.decision==='approve'&&['returned','proposed'].includes(s.status)||s.status==='not_effective'&&r.asOfDate>=p.data.effectiveDate||
    s.status==='expired'&&r.asOfDate<=p.data.reviewDate||r.canReview&&(p.revision!==latest.revision||review!==null||p.actor===subject)||
    r.canApprove&&p.data.reviewDate<r.today)return false;
  return true;
}
export function reviewPolicyCommand(r,decision,raw,subject){
  const p=r?.selected?.policy;
  if(!p||!r.canReview||p.actor===subject||r.selected.review||p.sha256!==r.latestPolicy.sha256||!['approve','return'].includes(decision)||decision==='approve'&&!r.canApprove)
    throw Error('Choose a current proposal prepared by a different person and a permitted review decision.');
  const value=raw.replace(/\r\n?/g,'\n').trim();if(!reason(value))throw Error('Enter the independent review reason in 1 to 1,000 characters.');
  return {action:'review_policy',policyRevision:p.revision,policySha256:p.sha256,decision,reason:value};
}
