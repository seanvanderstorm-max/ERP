import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wipFixture} from './helpers/wip-review-fixture.js';
import {journalEvidence} from '../src/wip/journals.js';
import {setupDatabase} from './helpers/database.js';
import {shadowFixture} from './helpers/shadow-fixture.js';
import {withScope} from '../src/db/scope.js';
test('same-cutoff remeasurement preserves approved history and calculates only the signed change',async()=>{
  const f=await wipFixture();
  try{
    await f.decide('measurement','prepare',f.fields(f.measurementInput),'writer',422);
    const old=await f.approve('forecast',f.forecastInput());
    const first=await f.approve('measurement',f.measurementInput);
    assert.equal(first.result.forecast.sha256,old.sha256);
    const actual=BigInt(f.measurementInput.documentedCents),forecast=BigInt(old.result.forecastCents);
    assert.equal(first.result.cumulativeEarnedCents,String((f.net*actual+forecast/2n)/forecast));
    await f.approve('forecast',f.forecastInput(String(f.net)));
    const revised=await f.approve('measurement',f.measurementInput);
    assert.equal(revised.result.cumulativeEarnedCents,String(actual));
    assert.equal(revised.result.changeFromPriorCents,String(actual-BigInt(first.result.cumulativeEarnedCents)));
    assert.equal(revised.result.previous.sha256,first.sha256);
    await f.decide('measurement','prepare',f.fields({...f.measurementInput,documentedCents:String(f.net+1n)}),'writer',422);
    assert.equal((await f.read('measurement/history')).items[3].sha256,first.sha256);
  }finally{await f.close();}
});
test('posted job costs use signed expense rows once and retain proof of reversals',async()=>{
  process.env.ROOF_SHADOW_POSTING='synthetic_only';
  const db=await setupDatabase();
  try{
    const f=await shadowFixture(db),scope={jobId:f.job.id,branchId:f.job.branchId};
    const read=(cutoff:string)=>withScope(db.pool,f.writer,c=>journalEvidence(c,scope,cutoff,'costs'));
    const entry=(await f.createShadow('entry',f.entryData)).result.record;await f.approveShadow(entry.id);
    const post=await f.postShadow(entry.id),day=f.entryData.accountingDate;
    const evidence=await read(day);assert.equal(evidence.totalCents,f.bill.packet.calculation.totalCents);
    assert.equal(evidence.sources.length,1);assert.equal(evidence.sources[0]!.journalId,post.result.journalId);
    assert.equal((await read('2000-01-01')).totalCents,'0');
    const reversal=(await f.createShadow('reversal',{...f.entryData,payableId:null,payableVersionId:null,targetJournalId:post.result.journalId})).result.record;
    await f.approveShadow(reversal.id);await f.postShadow(reversal.id);
    const corrected=await read(day);assert.equal(corrected.totalCents,'0');assert.equal(corrected.sources.length,2);
  }finally{await db.close();}
});
