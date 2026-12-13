import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {adjustmentFixture} from './helpers/wip-cost-adjustments.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';

test('partial reclassifications and credit reversals conserve signed costs, retain exact legs and permit a sourced void only while its destination is available',async()=>{
  const f=await adjustmentFixture();try{
    const initial=await f.state();assert.deepEqual(initial.originalTotals,f.classification.totals);assert.deepEqual(initial.adjustedTotals,initial.originalTotals);assert.equal(initial.reversedCents,'0');
    const cmd=f.move(initial,'MAT-25','reclassify','30000','excluded','eligible'),key=randomUUID(),a=wipSaved(await f.post(f.Q,cmd,key));
    assert.deepEqual(a.legs,[{disposition:'excluded',ruleCode:'STORE',amountCents:'-30000'},{disposition:'eligible',ruleCode:'STORE',amountCents:'30000'}]);
    assert.equal(a.adjustedTotals.eligibleCents,'3230000');assert.equal(a.adjustedTotals.excludedCents,'80000');
    const next=await f.state(),credit=f.move(next,'MAT-C','reverse','-2500','excluded',null);
    assert.equal((await f.post(f.Q,{...credit,amountCents:'2500'})).statusCode,409);assert.equal((await f.post(f.Q,{...credit,amountCents:'-10001'})).statusCode,409);
    assert.equal((await f.post(f.Q,{...credit,adjustmentDate:'2025-11-01'})).statusCode,409);
    const race=await Promise.all([f.post(f.Q,credit),f.post(f.Q,{...credit,amountCents:'-2000'})]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);
    const b=race.find(r=>r.statusCode===201)!.json().event,negative=BigInt(b.amountCents);assert.equal(b.reversedCents,String(negative));
    assert.equal(b.adjustedTotals.sourceCents,String(3317300n-negative));assert.equal(b.adjustedTotals.excludedCents,String(80000n-negative));
    const consume=wipSaved(await f.post(f.Q,f.move(await f.state(),'MAT-25','reverse','25000','eligible',null)));
    const voidIt=(s:V,e:V)=>({...f.common(s,'void_cost_adjustment'),targetId:e.id,targetSha256:e.sha256});
    assert.equal((await f.post(f.Q,voidIt(await f.state(),a))).statusCode,409);
    wipSaved(await f.post(f.Q,voidIt(await f.state(),consume)));
    const restored=wipSaved(await f.post(f.Q,voidIt(await f.state(),a)));assert.equal(restored.adjustedTotals.eligibleCents,'3200000');assert.equal(restored.reversedCents,b.amountCents);
    assert.equal((await f.post(f.Q,voidIt(await f.state(),a))).statusCode,409);assert.deepEqual((await f.post(f.Q,cmd,key)).json().event,a);
    assert.deepEqual((await f.get(f.Q+'/revisions/1')).json().event,a);assert.deepEqual((await f.get(f.K+'/revisions/1')).json().event,f.classification);
    const manifest=await financeManifest(f.db.pool,f.writer);assert.equal(manifest.wipCostAdjustmentEvents?.length,5);assert.deepEqual(manifest.wipCostAdjustmentEvents?.at(-1)?.event,restored);
  }finally{await f.close();}
});

test('a changed input invalidates fresh adjustments, preserves the earlier classification, and requires explicit closure or a void before its successor',async()=>{
  const f=await adjustmentFixture();try{
    const initial=await f.state(),cmd=f.move(initial,'MAT-25','reverse','1250','excluded',null);
    const a=wipSaved(await f.post(f.Q,cmd));
    const inventory=(await f.get(f.W)).json();wipSaved(await f.post(f.W,f.select([],inventory)));
    const stale=await f.state();assert.equal(stale.sourceCurrent,false);assert.equal(stale.canRecord,false);assert.equal(stale.canVoid,true);
    assert.equal((await f.post(f.Q,{...cmd,...fileHead(a)})).statusCode,409);
    const replacement=f.command([],(await f.get(f.K)).json());assert.equal((await f.post(f.K,replacement)).statusCode,409);
    const close=wipSaved(await f.post(f.Q,f.common(stale,'close_adjustment_basis')));assert.deepEqual(close.legs,[]);assert.equal(close.reversedCents,'1250');
    const fresh=wipSaved(await f.post(f.K,replacement));assert.equal(fresh.totals.sourceCents,'0');
    const old=(await f.get(f.Q+'?classificationRevision=1')).json();assert.equal(old.closed,true);assert.deepEqual(old.events,[a,close]);assert.deepEqual(old.adjustedTotals,a.adjustedTotals);
    assert.equal((await f.state()).classification.sha256,fresh.sha256);assert.equal((await f.state()).reversedCents,'0');
    assert.equal((await f.post(f.Q,{...f.common(await f.state(),'void_cost_adjustment'),targetId:a.id,targetSha256:a.sha256})).statusCode,409);
  }finally{await f.close();}
});

test('a private correction retains the exact supporting job file while restricted users see only permitted totals',async()=>{
  const f=await adjustmentFixture();try{
    const file=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'correction.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nReviewed source\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const s=await f.state(),evidence={kind:'job_document',documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256};
    const a=wipSaved(await f.post(f.Q,{...f.move(s,'CRANE-99','reverse','75','awaiting_evidence',null),reason:'Confidential duplicate crane expense',evidence}));
    assert.deepEqual(a.evidence,evidence);const hidden=(await f.get(f.Q,'restricted')).json();assert.equal(hidden.restricted,true);assert.deepEqual(hidden.events,[]);assert.deepEqual(hidden.items,[]);
    assert.equal(hidden.canRecord,false);assert.equal(hidden.adjustedTotals.awaitingEvidenceCents,'7225');assert.ok(!JSON.stringify(hidden).includes('Confidential'));
    assert.equal((await f.get(f.Q+'/revisions/1','restricted')).json().event,null);
    const source=(await f.get(f.Q+'/revisions/1')).json().event;assert.equal(source.classification.sha256,f.classification.sha256);assert.deepEqual(source.legs.map((l:V)=>l.ruleCode),[null,null]);
  }finally{await f.close();}
});
