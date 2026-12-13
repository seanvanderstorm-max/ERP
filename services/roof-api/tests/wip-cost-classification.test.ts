import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {approvedBranchPolicy,assignmentPath,assignPolicy} from './helpers/wip-assignment.js';
import {classificationFixture} from './helpers/wip-cost-classification.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
test('each selected signed cost and credit receives a matching named rule or explicit missing evidence and all three buckets reconcile to the cent',async()=>{
  const f=await classificationFixture();try{
    const state=(await f.get(f.K)).json(),cmd=f.command(f.decisions,state);
    assert.equal(state.sourceCurrent,false);assert.equal(state.canSave,true);assert.equal(state.policy.sha256,f.policy.sha256);
    const labor=state.rows.find((r:V)=>r.source.category==='labor'),crane=state.rows.find((r:V)=>r.source.category==='equipment');
    assert.deepEqual(labor.applicableRules,['LABOR']);assert.deepEqual(crane.applicableRules,[]);
    assert.equal((await f.post(f.K,{...cmd,decisions:cmd.decisions.slice(1)})).statusCode,409);
    assert.equal((await f.post(f.K,{...cmd,decisions:[...cmd.decisions,cmd.decisions[0]]})).statusCode,400);
    for(const [key,disposition,ruleCode] of [[labor.key,'excluded','LABOR'],[labor.key,'eligible','STORE'],[labor.key,'awaiting_evidence',null],[crane.key,'eligible',null]]){
      const invalid=cmd.decisions.map((d:V)=>d.key===key?{...d,disposition,ruleCode}:d);assert.equal((await f.post(f.K,{...cmd,decisions:invalid})).statusCode,409);
    }
    const key=randomUUID(),a=wipSaved(await f.post(f.K,cmd,key));assert.deepEqual(a.totals,{sourceCents:'3317300',eligibleCents:'3200000',excludedCents:'110000',awaitingEvidenceCents:'7300'});
    assert.deepEqual(a.items.find((r:V)=>r.key===labor.key).rule,f.policy.data.rules[0]);assert.equal(a.items.find((r:V)=>r.key===crane.key).rule,null);
    assert.equal((await f.get(f.K)).json().sourceCurrent,true);assert.deepEqual((await f.post(f.K,{...cmd,decisions:[...cmd.decisions].reverse()},key)).json().event,a);
    assert.equal((await f.post(f.K,{...cmd,...fileHead(a),reason:'Only a revision reason'})).statusCode,409);
    const moving=cmd.decisions.map((d:V)=>d.key===labor.key?{...d,disposition:'awaiting_evidence',reason:'Waiting on a reconciled time card.'}:d),b=wipSaved(await f.post(f.K,{...cmd,...fileHead(a),decisions:moving,reason:'Supervisor requested labor support.'}));
    assert.equal(b.totals.eligibleCents,'0');assert.equal(b.totals.awaitingEvidenceCents,'3207300');
    assert.deepEqual((await f.get(f.K+'/revisions/1')).json().event,a);assert.equal((await f.app.inject({url:b.inventory.apiPath,headers:{authorization:'writer'}})).json().event.sha256,f.inventory.sha256);
    const manifest=await financeManifest(f.db.pool,f.writer);assert.deepEqual(manifest.wipCostClassificationEvents?.map((v:V)=>v.event.sha256),[a.sha256,b.sha256]);
  }finally{await f.close();}
});
test('changing the approved policy or selected inventory requires an explicit reclassification, while an original zero-or-signed cost edition stays reproducible',async()=>{
  const f=await classificationFixture();try{
    const state=(await f.get(f.K)).json(),cmd=f.command(f.decisions,state),a=wipSaved(await f.post(f.K,cmd));
    const returned=await approvedBranchPolicy(f,{name:'General expense policy',rules:[{code:'OVERHEAD',category:'all',treatment:'excluded',wording:'All costs excluded from this point-in-time measurement.'}]});
    wipSaved(await f.post(assignmentPath+'/'+f.cutoff,{...assignPolicy(f.obligations,returned.policy,returned.review),...fileHead(f.assignment),reason:'Use the point-in-time source rules.'}));
    const stale=(await f.get(f.K)).json();assert.equal(stale.sourceCurrent,false);assert.equal(stale.canSave,false);assert.deepEqual(stale.rows,[]);
    assert.equal((await f.post(f.K,{...cmd,...fileHead(a),reason:'Reuse previous rules.'})).statusCode,409);
    const w=(await f.get(f.W)).json();const empty=wipSaved(await f.post(f.W,f.select([],w)));assert.equal(empty.totalCents,'0');
    const current=(await f.get(f.K)).json();assert.equal(current.canSave,true);assert.equal(current.policy.sha256,returned.policy.sha256);
    const b=wipSaved(await f.post(f.K,f.command([],current)));assert.deepEqual(b.totals,{sourceCents:'0',eligibleCents:'0',excludedCents:'0',awaitingEvidenceCents:'0'});
    assert.deepEqual((await f.get(f.K+'/revisions/1')).json().event,a);
    assert.equal((await f.app.inject({url:a.policy.apiPath,headers:{authorization:'writer'}})).json().event.sha256,f.policy.sha256);
  }finally{await f.close();}
});
