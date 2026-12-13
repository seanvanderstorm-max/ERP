import test from 'node:test';
import assert from 'node:assert/strict';
import {authenticPolicy,comparePolicyData,policyCommand,policyDraft,verifyPolicyPage} from '../src/lib/wip-policy.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),branch=id(1),pid=id(2);
const d={name:'Roof replacement percentage of completion',method:'cost_to_cost',effectiveDate:'2026-06-01',reviewDate:'2027-06-01',sourceReference:'Controller policy §4',reason:null,
  rules:[{code:'LABOR',category:'labor',treatment:'eligible',wording:'Direct crew labor.'},{code:'STORED',category:'materials',treatment:'review_required',wording:'Inspect actual control before inclusion.'}]};
async function stamp(e){return {...e,sha256:await handoffReportHash(e)};}
const initial={id:pid,policyId:pid,branchId:branch,revision:1,previousSha256:null,actor:'controller',createdAt:'2026-05-05T12:00:00Z',status:'proposed',action:'prepare_policy',data:d,financialEffect:'none'};
test('independently verifies scoped policy terms, costing rule wording, dates and keyset history',async()=>{
  const e=await stamp(initial);assert.ok(await authenticPolicy(e,branch,pid));assert.equal(await authenticPolicy(e,id(8),pid),false);
  const page={items:[e],nextAfterId:pid,canCreate:true,financialEffect:'none'};
  assert.equal(await verifyPolicyPage(page,branch,null,25),true);assert.equal(await verifyPolicyPage(page,branch,pid,25),false);
  assert.equal(await authenticPolicy({...e,data:{...d,method:'point_in_time_acceptance'}},branch),false);
  const invalid=await stamp({...initial,data:{...d,rules:[d.rules[0],d.rules[0]]}});assert.equal(await authenticPolicy(invalid,branch),false);
});
test('successor explains changed method and rule treatment, including added and removed rules in either edition',async()=>{
  const e=await stamp(initial),draft=policyDraft(e);draft.method='point_in_time_acceptance';draft.rules=[{...d.rules[1],treatment:'excluded'},{code:'FINAL',category:'all',treatment:'review_required',wording:'Document sign-off.'}];draft.reason='Acceptance terms revised';
  const cmd=policyCommand(draft,e);assert.equal(cmd.expectedSha256,e.sha256);assert.equal(e.data.rules[1].treatment,'review_required');
  const latest=await stamp({...initial,id:id(3),revision:2,previousSha256:e.sha256,data:{...d,method:cmd.method,rules:cmd.rules,reason:cmd.reason}});
  assert.ok(await authenticPolicy(latest,branch));const diff=comparePolicyData(e,latest);
  assert.deepEqual(diff.fields,[{field:'method',before:'cost_to_cost',after:'point_in_time_acceptance'}]);
  assert.deepEqual(diff.rules.map(r=>[r.code,Boolean(r.before),Boolean(r.after)]),[['LABOR',true,false],['STORED',true,true],['FINAL',false,true]]);
  assert.throws(()=>comparePolicyData(latest,e));assert.throws(()=>comparePolicyData(e,{...latest,policyId:id(8)}));
});
test('requires a sourced named rule and allows a future proposal or a one-day effective review period',()=>{
  const input={...d,effectiveDate:'2030-06-01',reviewDate:'2030-06-01'};assert.equal(policyCommand(input,null).reviewDate,input.effectiveDate);
  for(const change of [{rules:[]},{sourceReference:''},{name:''},{reviewDate:'2030-05-31'},{rules:[{...d.rules[0],code:'-bad'}]}]){
    assert.throws(()=>policyCommand({...input,...change},null));
  }
});
