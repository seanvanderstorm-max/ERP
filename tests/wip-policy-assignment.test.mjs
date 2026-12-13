import test from 'node:test';
import assert from 'node:assert/strict';
import {assignmentPage,assignPolicyCommand,authenticAssignment,validAssignmentView} from '../src/lib/wip-policy-assignment.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),h='a'.repeat(64),job={id:id(1),branchId:id(2),customerId:id(3)},day='2026-06-18',today='2026-11-20';
const j='/v1/jobs/'+job.id,pol='/v1/branches/'+job.branchId+'/wip-policies/'+id(4),pin={id:id(4),revision:1,sha256:h};
const base={...pin,contractReference:'R1',signedDate:'2026-06-17',originalAmountCents:'100000',apiPath:j+'/signed-base/revisions/1'};
const facts={...pin,apiPath:j+'/wip-workpaper/contract-facts/revisions/1'},obligations={...pin,apiPath:j+'/wip-workpaper/obligations/revisions/1'};
const policy={...pin,policyId:id(4),name:'Accepted POC',method:'cost_to_cost',effectiveDate:'2026-06-18',reviewDate:'2026-11-20',apiPath:pol+'/revisions/1'};
const review={...pin,actor:'reviewer',createdAt:'2026-06-16T20:00:00Z',apiPath:pol+'/reviews?policyRevision=1&asOfDate='+day};
const saved={...pin,jobId:job.id,branchId:job.branchId,customerId:job.customerId,cutoff:day,actor:'controller',createdAt:'2026-11-20T17:00:00Z',previousSha256:null,
  action:'assign_policy',base,facts,obligations,policy,review,reason:null,financialEffect:'none'};
const empty={jobId:job.id,branchId:job.branchId,cutoff:day,today,revision:0,sha256:null,latest:null,latestRestricted:false,base,facts,obligations,basisStatus:'ready',unassignedCount:0,canAssign:true,financialEffect:'none'};
async function stamp(v){const {sha256,...d}=v;return {...d,sha256:await handoffReportHash(d)};}
test('the assignment pins a complete job basis, policy and review independently at cutoff',async()=>{
  const latest=await stamp(saved);assert.ok(await authenticAssignment(latest,job,day));assert.ok(await validAssignmentView({...empty,latest,sha256:latest.sha256,revision:1},job,day));
  assert.equal(await authenticAssignment(latest,{...job,branchId:id(13)},day),false);
  assert.equal(await authenticAssignment(await stamp({...saved,review:{...review,apiPath:pol+'/reviews?policyRevision=2'}}),job,day),false);
  assert.ok(await validAssignmentView(empty,job,day));assert.equal(await validAssignmentView({...empty,unassignedCount:1},job,day),false);
});
test('historical eligibility can be inspected but new assignments require a still-current review period, with inclusive end day',()=>{
  const p={policyId:policy.policyId,revision:policy.revision,sha256:policy.sha256,data:{...policy}},rv={branchId:job.branchId,asOfDate:day,today,effective:{policy:p,review:{sha256:h,decision:'approve'}}};
  assert.equal(assignPolicyCommand(empty,rv,'').policyRevision,1);
  assert.throws(()=>assignPolicyCommand({...empty,today:'2026-11-21'},{...rv,today:'2026-11-21'},''));assert.throws(()=>assignPolicyCommand({...empty,canAssign:false},rv,''));
  assert.throws(()=>assignPolicyCommand(empty,{...rv,asOfDate:'2026-06-19'},''));assert.throws(()=>assignPolicyCommand({...empty,revision:1,sha256:h},rv,''));
});
test('cutoff pages are uncapped across a descending cursor and preserve restricted rows',()=>{
  const row={...pin,cutoff:day,policyName:policy.name,method:policy.method,restricted:false},p={items:[row],nextBeforeCutoff:day,financialEffect:'none'};
  assert.ok(assignmentPage(p,null,25));assert.equal(assignmentPage(p,day,25),false);
  assert.ok(assignmentPage({...p,items:[{...row,restricted:true,policyName:null,method:null}]},null,25));
});
