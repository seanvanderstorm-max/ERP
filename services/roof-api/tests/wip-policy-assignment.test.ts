import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {branchA2Id} from './helpers/principals.js';
import {approvedBranchPolicy,assignmentPath as A,assignPolicy,obligationsPath as O,workpaperMapping} from './helpers/wip-assignment.js';
import {workpaperFixture,wipSaved,type V} from './helpers/wip-workpaper.js';

test('a real uninsured contract can retain distinct dated policy assignments and reproduce a superseded cutoff without changing any other workpaper',async()=>{
  const f=await workpaperFixture({signedDate:'2020-06-03'}),date='2025-09-30',R=A+'/'+date;
  try{
    const {policy:p,review:r}=await approvedBranchPolicy(f),q=await approvedBranchPolicy(f,{name:'Signed acceptance approach',method:'point_in_time_acceptance'});
    assert.equal((await f.get(R)).json().basisStatus,'facts_needed');
    const {obligations:o,facts}=await workpaperMapping(f),cmd=assignPolicy(o,p,r),key=randomUUID();
    const initial=(await f.get(R)).json();assert.equal(initial.canAssign,true);assert.equal(initial.basisStatus,'ready');assert.equal(initial.unassignedCount,0);
    const before=(await f.get(A+'/2020-06-02')).json();assert.equal(before.basisStatus,'contract_after_cutoff');assert.equal(before.canAssign,false);
    const first=wipSaved(await f.post(R,cmd,key)),earlier=wipSaved(await f.post(A+'/2025-08-31',cmd));
    assert.equal(first.policy.method,'cost_to_cost');assert.equal(first.obligations.sha256,o.sha256);assert.equal(first.facts.sha256,facts.sha256);assert.equal(first.review.actor,f.reviewer.subject);
    assert.equal((await f.app.inject({url:first.review.apiPath,headers:{authorization:'writer'}})).json().selected.review.sha256,r.sha256);
    assert.equal((await f.post(R,{...cmd,...fileHead(first),reason:'Only edited reason'})).statusCode,409);
    const alternate={...assignPolicy(o,q.policy,q.review),...fileHead(first),reason:'Controller selected completion-based treatment.'};
    const entries=await Promise.all([f.post(R,alternate),f.post(R,{...alternate,reason:'A competing assignment.'})]);
    assert.deepEqual(entries.map(v=>v.statusCode).sort(),[201,409]);const second=wipSaved(entries.find(v=>v.statusCode===201)!);
    assert.equal(second.policy.method,'point_in_time_acceptance');assert.equal(second.previousSha256,first.sha256);
    const head=(await f.get(R)).json();assert.deepEqual(head.latest,second);assert.deepEqual((await f.get(R+'/revisions/1')).json().event,first);
    assert.deepEqual((await f.get(R+'/history?beforeRevision=2')).json().items,[first]);assert.deepEqual((await f.post(R,cmd,key)).json().event,first);
    const one=(await f.get(A+'?limit=1')).json(),two=(await f.get(A+'?limit=1&beforeCutoff='+one.nextBeforeCutoff)).json();assert.equal(one.items[0].sha256,second.sha256);
    assert.equal(two.items[0].sha256,earlier.sha256);assert.equal(two.nextBeforeCutoff,null);
    const manifest=await financeManifest(f.db.pool,f.writer);assert.deepEqual(manifest.wipPolicyAssignmentEvents?.map((v:V)=>v.event.sha256),[earlier.sha256,first.sha256,second.sha256]);
    const cleared=wipSaved(await f.post(O,{action:'assign_obligations',...fileHead(o),factsRevision:facts.revision,factsSha256:facts.sha256,obligations:[],reason:'Reconsider work groupings.'}));
    const refreshed=(await f.get(R)).json();assert.equal(refreshed.canAssign,false);assert.equal(refreshed.unassignedCount,2);assert.equal(refreshed.latest.sha256,second.sha256);
    assert.equal((await f.post(R,{...assignPolicy(cleared,p,r),...fileHead(second),reason:'Match revised scope'})).statusCode,409);
    assert.deepEqual((await f.get(R+'/revisions/1')).json().event,first);
  }finally{await f.close();}
});
test('a returned, never approved, different-branch or now expired policy cannot authorize a new cutoff, while an older expired assignment remains reproducible',async t=>{
  const f=await workpaperFixture({signedDate:'2020-01-01'}),R=A+'/2025-10-31';
  try{
    t.mock.timers.enable({apis:['Date'],now:new Date('2026-06-01T16:00:00Z').valueOf()});
    const {obligations:o}=await workpaperMapping(f),{policy:p,review:r}=await approvedBranchPolicy(f,{reviewDate:'2026-06-01'}),cmd=assignPolicy(o,p,r);
    const cross=await approvedBranchPolicy(f,{name:'Other branch'},branchA2Id);assert.equal((await f.post(R,assignPolicy(o,cross.policy,cross.review))).statusCode,409);
    for(const change of [{reviewSha256:'1'.repeat(64)},{policySha256:'a'.repeat(64)},{obligationsSha256:'a'.repeat(64)}])assert.equal((await f.post(R,{...cmd,...change})).statusCode,409);
    const first=wipSaved(await f.post(R,cmd));assert.equal((await f.get(A+'/2099-12-31')).statusCode,400);
    const fam='/v1/branches/'+f.job.branchId+'/wip-policies/'+p.policyId;
    const send=(route:string,payload:V,who='writer')=>f.app.inject({method:'POST',url:route,payload,headers:{authorization:who,'idempotency-key':randomUUID()}});
    const later=wipSaved(await send(fam,{action:'prepare_policy',...p.data,...fileHead(p),reviewDate:'2028-06-01',reason:'Controller proposes extension.'}));
    assert.equal((await f.post(A+'/2025-11-30',assignPolicy(o,later,r))).statusCode,409);
    const returned=wipSaved(await send(fam+'/reviews',{action:'review_policy',policyRevision:later.revision,policySha256:later.sha256,decision:'return',reason:'Need evidence of approval.'},'reviewer'));
    assert.equal((await f.post(A+'/2025-11-30',assignPolicy(o,later,returned))).statusCode,409);
    t.mock.timers.setTime(new Date('2026-06-02T16:00:00Z').valueOf());
    assert.equal((await f.post(A+'/2025-11-30',cmd)).statusCode,409);assert.equal((await f.get(R+'/revisions/1')).json().event.sha256,first.sha256);
    assert.equal((await f.app.inject({url:first.review.apiPath,headers:{authorization:'writer'}})).json().selected.eligibleForCutoff,true);
  }finally{t.mock.timers.reset();await f.close();}
});
