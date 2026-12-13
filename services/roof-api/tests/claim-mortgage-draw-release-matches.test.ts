import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {withScope} from '../src/db/scope.js';
import {caseHead,mortgageDrawFixture} from './helpers/mortgage-draw.js';

const pin=(v:Record<string,any>)=>({releaseRevision:v.revision,releaseSha256:v.sha256});
test('actual check releases can be apportioned to separate lender draws once, with source balances, unused final authority and correction history',async()=>{
  const f=await mortgageDrawFixture();
  try{
    const candidates=f.C+'/release-candidates',empty=(await f.get(f.C)).json(),a=f.draw;
    assert.deepEqual(empty.drawMatches,{items:[],count:0});assert.equal(empty.case.drawMatches,undefined);assert.equal((await f.get(candidates)).json().items.length,0);
    const b=(await f.post(f.C,{...f.drawTerms,...caseHead(a),drawReference:'Draw B',maximumCents:'9800'})).json().event;
    const r1=(await f.release(f.check,'DRAW-RELEASE-1','6000')).json().event,r2=(await f.release(r1,'DRAW-RELEASE-2','3000')).json().event;
    const page=(await f.get(candidates+'?limit=1')).json();assert.equal(page.items[0].release.sha256,r2.sha256);assert.equal(page.nextBeforeRevision,r2.revision);
    const page2=(await f.get(candidates+'?beforeRevision='+page.nextBeforeRevision+'&limit=1')).json();assert.equal(page2.items[0].release.sha256,r1.sha256);assert.equal(page2.nextBeforeRevision,null);
    const first={action:'match_draw_release',...caseHead(b),drawId:a.id,termsSha256:a.sha256,...pin(r1),amountCents:'3500',kind:'partial',sourceReference:'Draw A allocation from release notice 1'};
    const key=randomUUID(),race=await Promise.all([f.post(f.C,first,key),f.post(f.C,first,key)]);assert.deepEqual(race.map(v=>v.statusCode).sort(),[200,201]);
    const m1=race[0]!.json().event;assert.equal(m1.data.release.id,r1.id);assert.equal(m1.data.release.amountCents,'6000');assert.deepEqual(m1.data.terms,empty.draws.items[0].terms);
    assert.equal((await f.post(f.C,{...first,...caseHead(m1)})).statusCode,409);
    const partialB={...first,...caseHead(m1),drawId:b.id,termsSha256:b.sha256,amountCents:'2500',kind:'final',sourceReference:'Final allocation for B'};
    assert.equal((await f.post(f.C,{...partialB,amountCents:'2501'})).statusCode,409);const saved=await f.post(f.C,partialB);assert.equal(saved.statusCode,201,saved.body);const m2=saved.json().event;
    const pre=(await f.get(f.C)).json(),[da,db]=pre.draws.items;assert.deepEqual([da.matchedCents,da.remainingCents,da.availableToMatchCents],['3500','6900','6900']);
    assert.deepEqual([db.matchedCents,db.remainingCents,db.availableToMatchCents,db.finalMatch.sha256],['2500','7300','0',m2.sha256]);assert.equal(pre.currentCheck.remainingCents,'3000');
    assert.equal((await f.get(candidates)).json().items[1].remainingCents,'0');assert.equal((await f.post(f.C,{...partialB,...caseHead(m2),...pin(r2),amountCents:'1'})).statusCode,409);
    const revised=await f.post(f.C,{action:'revise_draw_terms',...caseHead(m2),drawId:a.id,termsSha256:a.sha256,lenderName:f.drawTerms.lenderName,conditions:'Revised lender ceiling',
      maximumCents:'3100',termsDate:null,sourceReference:'Corrected draw A',reason:'Lower amount stated in lender correction'});assert.equal(revised.statusCode,201,revised.body);
    const revisedDraw=(await f.get(f.C)).json().draws.items[0];assert.deepEqual([revisedDraw.remainingCents,revisedDraw.overMatchedCents,revisedDraw.availableToMatchCents],['0','400','0']);
    const undo={action:'void_draw_match',...caseHead(revised.json().event),matchId:m2.id,matchSha256:m2.sha256,reason:'Release assigned to wrong draw',sourceReference:'Controller correction 3'};
    const v=await f.post(f.C,undo);assert.equal(v.statusCode,201,v.body);const after=(await f.get(f.C)).json(),restored=after.draws.items[1];
    assert.deepEqual([restored.finalMatch,restored.matchedCents,restored.availableToMatchCents],[null,'0','9800']);
    assert.equal(after.drawMatches.items[1].status,'voided');assert.equal(after.drawMatches.items[1].voided.event.sha256,v.json().event.sha256);
    assert.equal((await f.get(candidates)).json().items[1].remainingCents,'2500');assert.deepEqual(pre.currentCheck,after.currentCheck);
    assert.deepEqual((await f.post(f.C,first,key)).json().event,m1);assert.deepEqual((await f.get('/handoff')).json().report.mortgageCases[0].case.drawMatches,after.drawMatches);
    const manifest=await collectionObservationsManifest(f.db.pool,f.writer);assert.deepEqual(manifest.mortgageCaseEvents?.slice(-4).map(r=>r.event.id),[m1.id,m2.id,revised.json().event.id,v.json().event.id]);
    const rows=await withScope(f.db.pool,f.writer,async c=>(await c.query('SELECT action,matched_release_revision,matched_release_sha256 FROM roof_ops.mortgage_case_event WHERE case_id=$1 ORDER BY revision',[f.check.checkId])).rows,true);
    assert.deepEqual(rows.filter(v=>v.matched_release_revision!==null).map(v=>[v.action,v.matched_release_revision,v.matched_release_sha256]),[
      ['match_draw_release',r1.revision,r1.sha256],['match_draw_release',r1.revision,r1.sha256]]);
  }finally{await f.close();}
});
test('draw matching checks scoped release identity, both independent amount ceilings and competing allocations under one lock',async()=>{
  const f=await mortgageDrawFixture();
  try{
    const b=(await f.post(f.C,{...f.drawTerms,...caseHead(f.draw),drawReference:'B',maximumCents:'300'})).json().event;
    const original=(await f.release(f.check,'CHECK-A-1','500')).json().event;
    const other=(await f.post(f.H,{...f.register,checkReference:'OTHER-CHECK'})).json().event,foreign=(await f.release(other,'CHECK-B-1','500')).json().event;
    const command={action:'match_draw_release',...caseHead(b),drawId:b.id,termsSha256:b.sha256,...pin(original),amountCents:'275',kind:'partial',sourceReference:'Allocation notice 12'};
    assert.equal((await f.post(f.C,{...command,...pin(foreign)})).statusCode,409);
    assert.equal((await f.post(f.C,{...command,amountCents:'301'})).statusCode,409);
    assert.equal((await f.post(f.C,{...command,amountCents:'0'})).statusCode,400);assert.equal((await f.post(f.C,{...command,releaseRevision:1})).statusCode,400);
    assert.equal((await f.post(f.C,command,randomUUID(),'reader')).statusCode,403);assert.equal((await f.get(f.C,'reader')).json().canManageDrawMatches,false);
    assert.equal((await f.get(f.C+'/release-candidates?limit=101')).statusCode,400);
    const concurrent=await Promise.all([f.post(f.C,command),f.post(f.C,{...command,drawId:f.draw.id,termsSha256:f.draw.sha256,amountCents:'490'})]);
    assert.deepEqual(concurrent.map(r=>r.statusCode).sort(),[201,409]);const winner=concurrent.find(r=>r.statusCode===201)!.json().event;
    const otherDraw=winner.data.drawId===b.id?f.draw:b,remaining=500n-BigInt(winner.data.amountCents);
    assert.equal((await f.post(f.C,{...command,...caseHead(winner),drawId:otherDraw.id,termsSha256:otherDraw.sha256,amountCents:String(remaining+1n)})).statusCode,409);
    const fill=await f.post(f.C,{...command,...caseHead(winner),drawId:otherDraw.id,termsSha256:otherDraw.sha256,amountCents:String(remaining)});assert.equal(fill.statusCode,201,fill.body);
    const balances=(await f.get(f.C+'/release-candidates')).json();assert.equal(balances.items.length,1);
    assert.deepEqual([balances.items[0].matchedCents,balances.items[0].remainingCents],['500','0']);
  }finally{await f.close();}
});
