import test from 'node:test';
import assert from 'node:assert/strict';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
import {authenticPolicyReview,policyEditionPin,reviewPolicyCommand,validReviewReport} from '../src/lib/wip-policy-review.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),branch=id(1),pid=id(2);
const base={id:pid,policyId:pid,branchId:branch,revision:1,previousSha256:null,actor:'preparer',action:'prepare_policy',createdAt:'2026-01-02T16:00:00Z',financialEffect:'none',status:'proposed',
  data:{name:'Company direct cost',method:'cost_to_cost',effectiveDate:'2026-01-04',reviewDate:'2026-12-30',sourceReference:'Policy 3',reason:null,
    rules:[{code:'LABOR',category:'labor',treatment:'eligible',wording:'Direct roof labor'}]}};
const stamp=async v=>({...v,sha256:await handoffReportHash(v)});
async function fixture(){
  const first=await stamp(base),second=await stamp({...base,id:id(3),revision:2,previousSha256:first.sha256,data:{...base.data,reason:'Update source',effectiveDate:'2026-07-01',sourceReference:'Policy 4'}});
  const review=async (p,decision)=>stamp({id:id(p.revision+4),revision:1,action:'review_policy',branchId:branch,policyId:pid,policy:policyEditionPin(p),decision,
    reason:'Read the source terms.\nCompared included costs.',actor:'reviewer',createdAt:'2026-02-23T10:00:00Z',financialEffect:'none'});
  const accepted=await review(first,'approve'),report={branchId:branch,policyId:pid,today:'2026-02-23',asOfDate:'2026-03-01',latestPolicy:policyEditionPin(second),
    selected:{policy:second,review:null,status:'proposed',eligibleForCutoff:false},effective:{policy:first,review:accepted},canReview:true,canApprove:true,financialEffect:'none'};
  return {first,second,accepted,report,review};
}
test('preparer cannot decide and a pending or returned successor leaves previous approved basis visible',async()=>{
  const {second,report,review}=await fixture();
  assert.ok(await validReviewReport(report,second,2,report.asOfDate,'reviewer'));
  assert.throws(()=>reviewPolicyCommand(report,'approve','Test',second.actor));assert.equal(reviewPolicyCommand(report,'return','  Explain\nreason. ','reviewer').reason,'Explain\nreason.');
  const got=await review(second,'return'),returned={...report,selected:{policy:second,review:got,status:'returned',eligibleForCutoff:false},canReview:false,canApprove:false};
  assert.ok(await validReviewReport(returned,second,2,report.asOfDate,'reviewer'));
  assert.equal(await authenticPolicyReview({...got,actor:second.actor},second),false);assert.throws(()=>reviewPolicyCommand(returned,'approve','Redo','reviewer'));
});
test('actual review is bound to the exact source, distinguishes future approval and includes the review-through date',async()=>{
  const {second,report,review}=await fixture(),accepted=await review(second,'approve');
  const future={...report,canReview:false,canApprove:false,selected:{policy:second,review:accepted,status:'not_effective',eligibleForCutoff:false}};
  assert.ok(await validReviewReport(future,second,2,future.asOfDate,'reviewer'));
  const onLastDay={...future,asOfDate:second.data.reviewDate,selected:{...future.selected,status:'approved',eligibleForCutoff:true},effective:{policy:second,review:accepted}};
  assert.ok(await validReviewReport(onLastDay,second,2,onLastDay.asOfDate,'reviewer'));
  assert.equal(await validReviewReport({...onLastDay,effective:null},second,2,onLastDay.asOfDate,'reviewer'),false);
  const after={...future,asOfDate:'2027-01-01',selected:{...future.selected,status:'expired'},effective:null};
  assert.ok(await validReviewReport(after,second,2,after.asOfDate,'reviewer'));
});
test('expired proposals can still be independently returned but cannot receive a new approval',async()=>{
  const {second,report}=await fixture(),expired={...report,today:'2027-01-02',canApprove:false};
  assert.ok(await validReviewReport(expired,second,2,expired.asOfDate,'reviewer'));assert.throws(()=>reviewPolicyCommand(expired,'approve','Late','reviewer'));
  assert.equal(reviewPolicyCommand(expired,'return','Review window closed','reviewer').decision,'return');
  assert.equal(await validReviewReport({...expired,canApprove:true},second,2,expired.asOfDate,'reviewer'),false);
});
