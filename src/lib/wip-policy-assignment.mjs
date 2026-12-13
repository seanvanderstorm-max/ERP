import {amendmentText} from './customer-amendments.mjs';
import {digest,same,uid,validPin,eventPin} from './collection-applications.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {contractFactPath,validBasePin} from './wip-contract-facts.mjs';
import {obligationPath} from './wip-obligations.mjs';
import {policyMethods,policyPath} from './wip-policy.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const assignmentsPath=job=>'/v1/jobs/'+job.id+'/wip-workpaper/assignments';
export const basisMessages={signed_base_needed:'A verified signed contract is required.',contract_after_cutoff:'The contract was signed after this cutoff.',facts_needed:'Cite the current signed contract facts.',
  obligations_needed:'Save an assignment of the current promised work.',unassigned_work:'Assign all outstanding work components to obligations.',restricted:'Private signed source access is required.',ready:'The signed contract and all work components are ready for assignment.'};
const exactPin=(v,path)=>validPin(v)&&v.apiPath===path+'/revisions/'+v.revision;
const text=v=>typeof v==='string'&&Boolean(v.trim());
export async function authenticAssignment(e,job,cutoff){
  if(!validPin(e)||e.jobId!==job.id||e.customerId!==job.customerId||e.branchId!==job.branchId||e.cutoff!==cutoff||!validDueDate(cutoff)||
    e.financialEffect!=='none'||e.action!=='assign_policy'||!text(e.actor)||!Number.isFinite(Date.parse(e.createdAt))||!validBasePin(e.base,job)||e.base.signedDate>cutoff||
    !exactPin(e.facts,contractFactPath(job))||!exactPin(e.obligations,obligationPath(job))||
    !(e.revision===1?e.previousSha256===null&&e.reason===null:digest(e.previousSha256)&&text(e.reason)))return false;
  const p=e.policy,r=e.review;if(!p||!uid(p.policyId))return false;
  const path=policyPath(job.branchId)+'/'+p.policyId;
  if(!exactPin(p,path)||!Object.hasOwn(policyMethods,p.method)||!text(p.name)||!validDueDate(p.effectiveDate)||!validDueDate(p.reviewDate)||
    p.effectiveDate>cutoff||p.reviewDate<cutoff||!validPin(r)||!text(r.actor)||!Number.isFinite(Date.parse(r.createdAt))||
    r.apiPath!==path+'/reviews?policyRevision='+p.revision+'&asOfDate='+cutoff)return false;
  const {sha256,...data}=e;return await handoffReportHash(data)===sha256;
}
export async function validAssignmentView(r,job,cutoff){
  if(!r||r.jobId!==job.id||r.branchId!==job.branchId||r.cutoff!==cutoff||!validDueDate(r.today)||r.cutoff>r.today||r.financialEffect!=='none'||
    typeof r.latestRestricted!=='boolean'||typeof r.canAssign!=='boolean'||!Object.hasOwn(basisMessages,r.basisStatus)||
    !Number.isSafeInteger(r.revision)||r.revision<0||(r.revision? !digest(r.sha256):r.sha256!==null)||r.latestRestricted&&(r.latest!==null||!r.revision)||
    !r.latestRestricted&&Boolean(r.revision)!==Boolean(r.latest)||r.latest!==null&&(!await authenticAssignment(r.latest,job,cutoff)||r.latest.sha256!==r.sha256||r.latest.revision!==r.revision)||
    r.base!==null&&!validBasePin(r.base,job)||r.facts!==null&&!exactPin(r.facts,contractFactPath(job))||r.obligations!==null&&!exactPin(r.obligations,obligationPath(job))||
    !(r.unassignedCount===null||Number.isSafeInteger(r.unassignedCount)&&r.unassignedCount>=0))return false;
  return (!r.canAssign||r.basisStatus==='ready')&&(r.basisStatus!=='ready'||r.base&&r.facts&&r.obligations&&r.unassignedCount===0&&r.base.signedDate<=cutoff);
}
export function assignPolicyCommand(r,review,reason){
  const effective=review?.effective,p=effective?.policy;
  if(!r.canAssign||r.basisStatus!=='ready'||review?.branchId!==r.branchId||review.asOfDate!==r.cutoff||review.today!==r.today||!p||!effective.review||effective.review.decision!=='approve'||
    p.data.effectiveDate>r.cutoff||p.data.reviewDate<r.cutoff||p.data.reviewDate<r.today)throw Error('Select an independently approved policy effective at the cutoff and still within review today.');
  return {action:'assign_policy',expectedRevision:r.revision,expectedSha256:r.sha256,obligationsRevision:r.obligations.revision,obligationsSha256:r.obligations.sha256,
    policyId:p.policyId,policyRevision:p.revision,policySha256:p.sha256,reviewSha256:effective.review.sha256,reason:r.revision?amendmentText(reason,500,'the assignment revision reason'):null};
}
export function assignmentPage(r,before,limit){
  if(r?.financialEffect!=='none'||!Array.isArray(r.items)||r.items.length>limit)return false;
  let prior=before;
  for(const row of r.items){
    if(!validDueDate(row.cutoff)||!validPin(row)||typeof row.restricted!=='boolean'||prior&&row.cutoff>=prior||
      !row.restricted&&(!text(row.policyName)||!Object.hasOwn(policyMethods,row.method)))return false;
    prior=row.cutoff;
  }
  return r.nextBeforeCutoff===null||r.items.length>0&&r.nextBeforeCutoff===prior;
}
export function verifiedAssignmentLinks(e,{base,fact,obligation,policy,review}){
  return same(eventPin(base),eventPin(e.base))&&same(fact.base,e.base)&&same(eventPin(fact),eventPin(e.facts))&&same(obligation.facts,e.facts)&&same(obligation.base,e.base)&&
    same(eventPin(obligation),eventPin(e.obligations))&&obligation.data.unassigned.length===0&&same(eventPin(policy),eventPin(e.policy))&&policy.policyId===e.policy.policyId&&
    policy.data.name===e.policy.name&&policy.data.method===e.policy.method&&policy.data.effectiveDate===e.policy.effectiveDate&&policy.data.reviewDate===e.policy.reviewDate&&
    same(eventPin(review),eventPin(e.review))&&review.decision==='approve'&&review.actor===e.review.actor&&review.createdAt===e.review.createdAt;
}
