import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wipFixture} from './helpers/wip-review-fixture.js';
import {setupDatabase} from './helpers/database.js';
import {arShadowFixture} from './helpers/ar-shadow-fixture.js';
import {journalEvidence} from '../src/wip/journals.js';
import {withScope} from '../src/db/scope.js';
test('WIP reconciles pre-tax gross billings once, including billed retainage and credits',async()=>{
  const f=await wipFixture();
  try{
    await f.approve('forecast',f.forecastInput());
    const m=await f.approve('measurement',f.measurementInput);
    const b=await f.approve('billing',f.billingInput),billed=BigInt(f.billingInput.documentedCents);
    assert.equal(b.result.measurement.sha256,m.sha256);
    assert.equal(b.result.overbilledCents,String(billed-BigInt(m.result.cumulativeEarnedCents)));
    assert.equal(b.result.underbilledCents,'0');assert.equal(b.result.retainedIncludedCents,f.billingInput.includedRetainageCents);
    await f.decide('billing','prepare',f.fields({...f.billingInput,includedRetainageCents:String(billed+1n)}),'writer',422);
    const posted=await f.approve('billing',{...f.billingInput,source:'posted',documentedCents:'0',includedRetainageCents:'0'});
    assert.equal(posted.result.underbilledCents,m.result.cumulativeEarnedCents);
    assert.equal(posted.result.billedBeforeTaxCents,'0');assert.equal(posted.result.postingAuthorized,false);
  }finally{await f.close();}
});
test('contract billing evidence distinguishes invoice base, tax and approved customer credits',async()=>{
  process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';
  const db=await setupDatabase();
  try{
    const f=await arShadowFixture(db),scope={contractId:f.invoice.packet.contract.id,jobId:f.job.id,branchId:f.job.branchId};
    const read=()=>withScope(db.pool,f.writer,c=>journalEvidence(c,scope,f.day,'billings'));
    const entry=(await f.createAr('entry',f.entryData)).result.record;await f.approveAr(entry.id);await f.postAr(entry.id);
    assert.equal((await read()).totalCents,f.invoice.packet.calculation.baseCents);
    const credit=(await f.createBilling('credit',f.creditData(f.basis,f.invoice,f.entryData.billingVersionId))).result.record;
    const ca=await f.acceptBilling(credit.id);
    const request=(await f.createAr('entry',{...f.entryData,billingId:credit.id,billingVersionId:ca.result.versionId},'wip-credit-entry')).result.record;
    await f.approveAr(request.id);await f.postAr(request.id);
    const evidence=await read();assert.equal(evidence.sources.length,2);
    assert.equal(evidence.totalCents,String(BigInt(f.invoice.packet.calculation.baseCents)+BigInt(credit.packet.calculation.baseCents)));
  }finally{await db.close();}
});
