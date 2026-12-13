import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {fileHead} from './helpers/depreciation-file.js';
import {forecastFixture,observedCommitment} from './helpers/wip-forecast-detail.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
const overlap=(g:V,amountCents:string,eligibleAmountCents:string)=>({key:g.key,sourceSha256:g.source.sha256,amountCents,eligibleAmountCents,basis:'Vendor balance is included in the detailed material takeoff.'});
test('an estimate can remove the included portion of an exact verified commitment once, retaining both original inputs and explicit eligible/excluded amounts',async()=>{
  const f=await forecastFixture();try{
    await f.observe(observedCommitment());await f.observe(observedCommitment({sourceSystem:'Supplier acknowledgment'}));
    const rows=(await f.get(f.F+'/commitments')).json().items;assert.equal(rows.length,1);const g=rows[0];
    const terms={materials:{eligibleCommitmentCents:'250000',remainingEstimateCents:'500000',eligibleRemainingEstimateCents:'400000'}};
    const prior=wipSaved(await f.post(f.F,f.prepare(await f.forecastState(),terms)));assert.equal(prior.totals.toCompleteCents,'800000');assert.equal(Object.hasOwn(prior,'overlaps'),false);
    const current=await f.forecastState(),base=f.prepare(current,terms),input=overlap(g,'150000','120000'),cmd={...base,overlaps:[input]},key=randomUUID();
    assert.equal((await f.post(f.F,{...cmd,overlaps:[input,input]})).statusCode,400);
    for(const [amount,eligible] of [['300001','250000'],['150000','80000'],['260000','260000']])
      assert.equal((await f.post(f.F,{...base,overlaps:[overlap(g,amount!,eligible!)]})).statusCode,409);
    const a=wipSaved(await f.post(f.F,cmd,key));assert.equal(a.totals.commitmentCents,'300000');assert.equal(a.totals.remainingEstimateCents,'500000');
    assert.equal(a.totals.overlapCents,'150000');assert.equal(a.totals.eligibleOverlapCents,'120000');assert.equal(a.totals.toCompleteCents,'650000');assert.equal(a.totals.eligibleToCompleteCents,'530000');
    assert.equal(BigInt(prior.totals.forecastCents)-BigInt(a.totals.forecastCents),150000n);assert.deepEqual(a.overlaps[0],{...input,category:'materials',source:g.source});
    assert.deepEqual((await f.get(f.F+'/revisions/1')).json().event,prior);assert.deepEqual((await f.post(f.F,cmd,key)).json().event,a);
    const next=f.prepare(await f.forecastState(),terms);assert.equal((await f.post(f.F,next)).statusCode,409);
    const back=wipSaved(await f.post(f.F,{...next,overlaps:[],reason:'The revised estimate excludes the supplier order.'}));assert.equal(back.totals.overlapCents,'0');assert.equal(back.totals.toCompleteCents,'800000');
    assert.deepEqual((await f.get(f.F+'/revisions/2')).json().event,a);
  }finally{await f.close();}
});
test('the full set of reviewed sources shares the category estimate cap and a revised source cannot reuse the old balance or a stale forecast head',async()=>{
  const f=await forecastFixture();try{
    const original=await f.observe(observedCommitment());await f.observe(observedCommitment({lineReference:'2',remainingCents:'200000'}));
    const groups=(await f.get(f.F+'/commitments')).json().items,first=groups.find((g:V)=>g.source.lineReference==='1'),second=groups.find((g:V)=>g.source.lineReference==='2');
    const terms={materials:{eligibleCommitmentCents:'350000',remainingEstimateCents:'250000',eligibleRemainingEstimateCents:'180000'}};
    const base=f.prepare(await f.forecastState(),terms),overlaps=[overlap(first,'150000','100000'),overlap(second,'125000','80000')];
    assert.equal((await f.post(f.F,{...base,overlaps})).statusCode,409);
    const good=[overlap(first,'100000','75000'),overlap(second,'100000','75000')];const a=wipSaved(await f.post(f.F,{...base,overlaps:good}));assert.equal(a.totals.toCompleteCents,'550000');
    await f.observe(observedCommitment({...fileHead(original),asOfDate:'2025-10-28',remainingCents:'65000',reason:'A partial order was received.'}),original);
    const revised=f.prepare(await f.forecastState(),{materials:{...terms.materials,eligibleCommitmentCents:'245000'}});assert.equal((await f.post(f.F,{...revised,overlaps:good})).statusCode,409);
    const refreshed=(await f.get(f.F+'/commitments')).json().items.find((g:V)=>g.source.lineReference==='1');assert.notEqual(refreshed.source.sha256,first.source.sha256);
    const cmd={...revised,overlaps:[overlap(refreshed,'50000','48000'),overlap(second,'100000','95000')]};
    const race=await Promise.all([f.post(f.F,cmd),f.post(f.F,{...cmd,reason:'Competing revision against the same source head.'})]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);assert.deepEqual((await f.get(f.F+'/revisions/1')).json().event,a);
  }finally{await f.close();}
});
