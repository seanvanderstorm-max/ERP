import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {policyFixture,proposedPolicy} from './helpers/wip-policy.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';

const p={...proposedPolicy,effectiveDate:'2000-01-01',reviewDate:'2099-12-31'};
const decide=(event:V,decision='approve')=>({action:'review_policy',policyRevision:event.revision,policySha256:event.sha256,decision,reason:'Compared the rule against field reporting.\nConfirmed with the controller.'});
test('policy decisions are independent and an approved dated edition remains effective while a successor is proposed or returned',async()=>{
  const f=await policyFixture();
  try{
    const first=wipSaved(await f.post('',p)),P='/'+first.id,R=P+'/reviews';
    assert.equal((await f.get(R)).json().canReview,false);assert.equal((await f.get(R,'reviewer')).json().canApprove,true);
    assert.equal((await f.post(R,decide(first),randomUUID(),'writer')).statusCode,409);
    assert.equal((await f.post(R,decide(first),randomUUID(),'reader')).statusCode,403);
    const before=await financeManifest(f.db.pool,f.actors.writer!);assert.equal(before.wipPolicyReviewEvents,undefined);
    const key=randomUUID(),yes=wipSaved(await f.post(R,decide(first),key,'reviewer'));assert.equal(yes.actor,f.actors.reviewer!.subject);
    assert.deepEqual(yes.policy,{id:first.id,revision:1,sha256:first.sha256,apiPath:'/v1/branches/'+f.branch+'/wip-policies/'+first.id+'/revisions/1'});
    assert.equal((await f.post(R,decide(first,'return'),key,'reviewer')).statusCode,409);
    const second=wipSaved(await f.post(P,{...p,...fileHead(first),method:'point_in_time_acceptance',reason:'Evaluate signed acceptance.'}));
    let result=(await f.get(R+'?asOfDate=2090-06-01')).json();assert.equal(result.selected.status,'proposed');assert.deepEqual(result.effective,{policy:first,review:yes});
    const no=wipSaved(await f.post(R,decide(second,'return'),randomUUID(),'reviewer'));
    result=(await f.get(R+'?asOfDate=2090-06-01')).json();assert.equal(result.selected.status,'returned');assert.equal(result.selected.eligibleForCutoff,false);
    assert.deepEqual(result.selected.review,no);assert.deepEqual(result.effective.review,yes);
    assert.deepEqual((await f.post(R,decide(first),key,'reviewer')).json(),{event:yes,replayed:true});
    const third=wipSaved(await f.post(P,{...p,...fileHead(second),effectiveDate:'2090-06-10',reviewDate:'2090-06-12',reason:'Correct the eligibility documentation.'}));
    const later=wipSaved(await f.post(R,decide(third),randomUUID(),'reviewer'));
    const view=async(date:string,rev:number)=>(await f.get(R+'?asOfDate='+date+'&policyRevision='+rev)).json();
    assert.equal((await view('2090-06-09',3)).selected.status,'not_effective');assert.deepEqual((await view('2090-06-09',1)).effective.review,yes);
    assert.equal((await view('2090-06-10',3)).selected.eligibleForCutoff,true);assert.equal((await view('2090-06-12',3)).effective.review.sha256,later.sha256);
    assert.equal((await view('2090-06-10',1)).selected.status,'superseded');
    result=await view('2090-06-13',3);assert.equal(result.selected.status,'expired');assert.equal(result.effective,null);
    assert.equal((await view('2090-06-13',1)).selected.eligibleForCutoff,false);assert.deepEqual((await f.get(P+'/revisions/1')).json().event,first);
    const manifest=await financeManifest(f.db.pool,f.actors.writer!);assert.deepEqual(manifest.wipPolicyReviewEvents?.map((v:V)=>v.event.sha256),[yes.sha256,no.sha256,later.sha256]);
  }finally{await f.close();}
});
test('conflicting reviews resolve once and expired, wrong-branch or stale proposals cannot gain approval',async()=>{
  const f=await policyFixture();
  try{
    const expired=wipSaved(await f.post('',{...p,reviewDate:'2001-03-01'})),P='/'+expired.id,R=P+'/reviews';
    const view=(await f.get(R,'reviewer')).json();assert.equal(view.canApprove,false);assert.equal(view.canReview,true);
    assert.equal((await f.post(R,decide(expired),randomUUID(),'reviewer')).statusCode,409);
    assert.equal(wipSaved(await f.post(R,decide(expired,'return'),randomUUID(),'reviewer')).decision,'return');
    const b=wipSaved(await f.post(P,{...p,...fileHead(expired),reason:'Renew the review-through date.'}));
    const c=wipSaved(await f.post(P,{...p,...fileHead(b),sourceReference:'Policy register, row 10',reason:'Renew the evidence citation.'}));
    assert.equal((await f.post(R,decide(b),randomUUID(),'reviewer')).statusCode,409);
    assert.equal((await f.get(R+'?policyRevision=2','reviewer')).json().canReview,false);
    assert.equal((await f.post(R,{...decide(c),reason:' \n '},randomUUID(),'reviewer')).statusCode,400);
    assert.equal((await f.post(R,{...decide(c),policySha256:'1'.repeat(64)},randomUUID(),'reviewer')).statusCode,409);
    assert.equal((await f.get(R,'offsite')).statusCode,403);assert.equal((await f.get(R,'offsite',f.otherBranch)).statusCode,404);
    assert.equal((await f.get(R+'?policyRevision=4')).statusCode,404);assert.equal((await f.get(R+'?asOfDate=2001-02-29')).statusCode,400);
    const race=await Promise.all(['approve','return'].map(d=>f.post(R,decide(c,d),randomUUID(),'reviewer')));
    assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);const committed=wipSaved(race.find(r=>r.statusCode===201)!);
    assert.deepEqual((await f.get(R)).json().selected.review,committed);
  }finally{await f.close();}
});
