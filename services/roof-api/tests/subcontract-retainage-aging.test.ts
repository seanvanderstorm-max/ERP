import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createApp} from '../src/http/app.js';
import {disbursementCommand} from '../src/disbursements/service.js';
import {setupDatabase} from './helpers/database.js';
import {disbursementFixture} from './helpers/disbursement-fixture.js';

process.env.ROOF_SHADOW_POSTING='synthetic_only';
test('supplier cutoff uses approved bill versions and releases with their original job and source evidence',async()=>{
  const db=await setupDatabase();
  let app:ReturnType<typeof createApp>|undefined;
  try {
    const f=await disbursementFixture(db,true,{rateBps:1100,agreementReference:'SUB-AGE'});
    let acting=f.writer;app=createApp({pool:db.pool,authenticate:async()=>acting});
    const today=new Date().toISOString().slice(0,10),base='/v1/supplier-payments/retainage-aging?asOf=';
    async function get(asOf:string,jobId=f.job.id) {
      const r=await app!.inject({url:base+asOf+'&jobId='+jobId});assert.equal(r.statusCode,200,r.body);return r.json();
    }
    const first=await get(today),orig=first.positions[0];assert.equal(first.totalHeldCents,'545');
    assert.deepEqual([orig.jobId,orig.billId,orig.vendorId,orig.reference],[f.job.id,f.bill.id,f.vendor.id,f.bill.packet.calculation.reference]);
    assert.equal(orig.items[0].sourceId,f.billPin.billVersionId);
    const p=await f.policy(),r=(await f.create('retainage_release',{title:'Subcontractor release on approved job',documents:f.documents,
      policyId:p.id,policyVersionId:p.versionId,vendorId:f.vendor.id,...f.billPin,reference:'AGING-REL',releaseDate:f.day,
      amountCents:'200',notes:'Written authorization under SUB-AGE'})).result.record;
    assert.equal((await get(today)).totalHeldCents,'545');
    await f.approve(r.id);
    const adjusted=await get(today);
    assert.equal(adjusted.totalHeldCents,'345');assert.equal(adjusted.positions[0].items[0].sourceId,f.billPin.billVersionId);
    assert.deepEqual(adjusted.positions[0].movements.map((m:any)=>m.changeCents),['545','-200']);
    assert.equal((await get(new Date(Date.parse(today)-86400000).toISOString().slice(0,10))).positions.length,0);
    await disbursementCommand(db.pool,f.writer,'create',{kind:'payment',data:f.paymentData(p)},'aging-unapplied-payment');
    assert.equal((await get(today)).totalHeldCents,'345');
    assert.equal((await app.inject({url:base+today+'&jobId='+randomUUID()})).statusCode,404);
    assert.equal((await app.inject({url:base+'2024-02-30'})).statusCode,400);
    acting={...f.writer,grants:f.writer.grants.filter(g=>g!=='disbursements:read')};
    assert.equal((await app.inject({url:base+today})).statusCode,403);
  }finally{await app?.close();await db.close();}
});
