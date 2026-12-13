import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {mortgageCheckFixture} from './helpers/mortgage-case.js';

const head=(v:Record<string,any>)=>({expectedRevision:v.revision,expectedSha256:v.sha256});
const source={drawReference:'Draw A',lenderName:'Stated lender',conditions:'Complete dry-in.\r\nProvide roof deck photos.',maximumCents:'17405',termsDate:null,sourceReference:'Draw letter A, page 2'};
test('lender draw terms preserve printed limits and conditions with independent history, remaining capacity and no presumed receipt or cash reservation',async()=>{
  const f=await mortgageCheckFixture();
  try{
    const open=(await f.post(f.C,f.command(f.check))).json().event,before=(await f.get(f.C)).json();
    assert.deepEqual(before.draws,{items:[],count:0});assert.equal(before.case.draws,undefined);assert.equal(before.canManageDraws,true);
    assert.equal((await f.get(f.C,'reader')).json().canManageDraws,false);
    const first={action:'record_draw_terms',...head(open),...source},key=randomUUID();
    assert.equal((await f.post(f.C,first,randomUUID(),'reader')).statusCode,403);
    const both=await Promise.all([f.post(f.C,first,key),f.post(f.C,first,key)]);assert.deepEqual(both.map(r=>r.statusCode).sort(),[200,201]);
    const a=both[0]!.json().event;assert.equal(a.data.conditions,source.conditions.replace('\r\n','\n'));assert.equal(a.data.drawId,a.id);
    assert.equal((await f.post(f.C,{...first,...head(a),drawReference:' ＤＲＡＷ   ａ '})).statusCode,409);
    const second=await f.post(f.C,{...first,...head(a),drawReference:'Draw B',maximumCents:'0',conditions:'No funds authorized yet',termsDate:'2020-01-01'});
    assert.equal(second.statusCode,201,second.body);const b=second.json().event;
    const next={action:'revise_draw_terms',...head(b),drawId:a.id,termsSha256:a.sha256,reason:'Lender replaced draft figure',
      lenderName:'Actual servicing lender',conditions:'Submit final inspection report',maximumCents:'15725',termsDate:'2020-02-29',sourceReference:'Draw letter A, corrected page 2'};
    assert.equal((await f.post(f.C,{...next,termsSha256:b.sha256})).statusCode,409);
    const response=await f.post(f.C,next);assert.equal(response.statusCode,201,response.body);const c=response.json().event;
    const dto=(await f.get(f.C)).json(),[one,two]=dto.draws.items;
    assert.equal(dto.draws.count,2);assert.deepEqual(dto.case.draws,dto.draws);assert.deepEqual(dto.currentCheck,before.currentCheck);
    assert.deepEqual([one.matchedCents,one.remainingCents,one.overMatchedCents,two.remainingCents],['0',next.maximumCents,'0','0']);
    assert.equal(one.originalTerms.sha256,a.sha256);assert.equal(one.terms.sha256,c.sha256);assert.equal(one.lenderName,next.lenderName);
    assert.equal(one.revisions[0].maximumCents,source.maximumCents);assert.equal(one.revisions[0].termsDate,null);assert.equal(one.revisions[1].reason,next.reason);
    assert.equal(one.revisions[1].sourceReference,next.sourceReference);assert.equal(two.originalTerms.id,b.id);
    const released=await f.release(f.check,'OBSERVED-UNASSIGNED','2100');assert.equal(released.statusCode,201,released.body);
    const after=(await f.get(f.C)).json();assert.equal(after.currentCheck.remainingCents,'9900');assert.deepEqual(after.draws,dto.draws);
    assert.deepEqual((await f.get('/handoff')).json().report.mortgageCases[0].case.draws,dto.draws);
    assert.deepEqual((await f.post(f.C,first,key)).json().event,a);
    assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).mortgageCaseEvents?.slice(-3).map(v=>v.event.id),[a.id,b.id,c.id]);
  }finally{await f.close();}
});
test('multiple draw terms reject stale concurrent corrections and malformed or unobserved source values without modifying prior accepted facts',async()=>{
  const f=await mortgageCheckFixture();
  try{
    const open=(await f.post(f.C,f.command(f.check))).json().event,first={action:'record_draw_terms',...head(open),...source};
    for(const bad of [{maximumCents:-1},{maximumCents:'1.01'},{maximumCents:'01'},{maximumCents:'1234567890123456'},{conditions:'  '},
      {conditions:'A\x00B'},{conditions:'a'.repeat(2001)},{sourceReference:''},{lenderName:''},{termsDate:'2026-02-29'},{termsDate:'9999-11-11'}]){
      assert.equal((await f.post(f.C,{...first,...bad})).statusCode,400);
    }
    const a=(await f.post(f.C,first)).json().event,rev={action:'revise_draw_terms',...head(a),drawId:a.id,termsSha256:a.sha256,lenderName:source.lenderName,
      conditions:a.data.conditions,maximumCents:source.maximumCents,termsDate:null,sourceReference:source.sourceReference,reason:'Review the source'};
    assert.equal((await f.post(f.C,rev)).statusCode,409);assert.equal((await f.post(f.C,{...rev,drawId:randomUUID()})).statusCode,409);
    const race=await Promise.all(['1','999999999999999'].map(maximumCents=>f.post(f.C,{...rev,maximumCents})));
    assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);const saved=race.find(r=>r.statusCode===201)!.json().event;
    const dto=(await f.get(f.C)).json();assert.equal(dto.draws.items[0].remainingCents,saved.data.maximumCents);
    assert.equal(dto.draws.items[0].revisions.length,2);assert.equal(dto.revision,3);
    assert.equal((await f.post(f.C,{...rev,...head(saved),maximumCents:'120'})).statusCode,409);
  }finally{await f.close();}
});
