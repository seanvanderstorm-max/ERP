import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {withScope} from '../src/db/scope.js';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {policyFixture,proposedPolicy as p} from './helpers/wip-policy.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
test('a branch can preserve successive proposed recognition methods, applicability dates and ordered rules before it has any contracts',async()=>{
  const f=await policyFixture();
  try{
    const empty=(await f.get('')).json();assert.equal(empty.canCreate,true);assert.deepEqual(empty.items,[]);
    const key=randomUUID(),a=wipSaved(await f.post('',p,key)),P='/'+a.policyId;assert.equal(a.id,a.policyId);assert.equal(a.status,'proposed');
    assert.deepEqual(a.data.rules,p.rules);assert.equal(a.financialEffect,'none');assert.deepEqual((await f.post('',p,key)).json().event,a);
    const next={...p,...fileHead(a),method:'point_in_time_acceptance',effectiveDate:'2030-03-01',reviewDate:'2030-03-01',
      rules:[{code:'CLOSE',category:'all',treatment:'excluded',wording:'This method measures satisfaction at customer acceptance.'}],reason:'Separate accepted completion from process estimates.'};
    const b=wipSaved(await f.post(P,next));assert.equal(b.policyId,a.id);assert.equal(b.previousSha256,a.sha256);assert.deepEqual((await f.get(P)).json().latest,b);
    assert.deepEqual((await f.get(P+'/revisions/1')).json().event,a);assert.deepEqual((await f.get(P+'/history?beforeRevision=2')).json().items,[a]);
    assert.equal((await f.post(P,{...next,...fileHead(b),reason:'Only a new explanation'})).statusCode,409);assert.equal((await f.post(P,next)).statusCode,409);
    assert.equal((await f.post(P,{...next,...fileHead(b),name:'Other label'},key)).statusCode,409);
    assert.equal((await f.get(P+'/revisions/3')).statusCode,404);
    const before=(await financeManifest(f.db.pool,f.actors.writer!));assert.deepEqual(before.wipPolicyEvents?.map((r:V)=>r.event.sha256),[a.sha256,b.sha256]);
    assert.equal(before.jobSignedBaseEvents,undefined);
    const count=await withScope(f.db.pool,f.actors.writer!,async c=>(await c.query('SELECT count(*) FROM roof_ops.job_amendment_base_event')).rows[0].count,true);assert.equal(count,'0');
  }finally{await f.close();}
});
test('policy versions validate proposed rules, protect branch membership, bind request keys, and can be paged despite colliding names in another branch',async()=>{
  const f=await policyFixture();
  try{
    for(const value of [{rules:[]},{method:'automatic'},{effectiveDate:'2025-02-29'},{reviewDate:'2024-01-01'},
      {rules:[p.rules[0],{...p.rules[0],code:'labor'}]},{rules:[{...p.rules[0],treatment:'posted'}]},{sourceReference:' '},{reason:'Unneeded first reason'}])
      assert.equal((await f.post('',{...p,...value})).statusCode,400);
    assert.equal((await f.post('',p,randomUUID(),'reader')).statusCode,403);assert.equal((await f.get('','reader')).json().canCreate,false);
    const race=await Promise.all([f.post('',p),f.post('',{...p,name:'  COMMERCIAL   COST   PROGRESS  '})]);
    assert.deepEqual(race.map(v=>v.statusCode).sort(),[201,409]);const winner=wipSaved(race.find(v=>v.statusCode===201)!);
    const other=wipSaved(await f.post('',p,randomUUID(),'offsite',f.otherBranch));assert.notEqual(other.id,winner.id);
    assert.equal((await f.get('/'+other.id)).statusCode,404);assert.equal((await f.get('/'+other.id,'writer',f.otherBranch)).statusCode,403);
    const q=wipSaved(await f.post('',{...p,name:'Maintenance policy'}));
    const one=(await f.get('?limit=1')).json(),two=(await f.get('?limit=1&afterId='+one.nextAfterId)).json();
    assert.deepEqual([one.items[0].id,two.items[0].id].sort(),[q.id,winner.id].sort());assert.equal(two.nextAfterId,null);
    assert.deepEqual((await f.get('','offsite',f.otherBranch)).json().items.map((r:V)=>r.id),[other.id]);
    assert.equal((await f.post('/'+q.policyId,{...p,...fileHead(q),name:winner.data.name,reason:'Rename'})).statusCode,409);
    assert.equal((await f.get('?limit=101')).statusCode,400);
  }finally{await f.close();}
});
