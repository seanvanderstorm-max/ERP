import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createApp} from '../src/http/app.js';
import {calendarDay} from '../src/supplements/package-submissions.js';
import {arShadowFixture} from './helpers/ar-shadow-fixture.js';
import {setupDatabase} from './helpers/database.js';

process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';
test('accepted customer billing and AR simulations retain separate signed lines, original proof, cutoff and live permissions',async t=>{
  const day=calendarDay(new Date().toISOString(),'America/Chicago');
  t.mock.timers.enable({apis:['Date'],now:new Date(day+'T18:00:00Z')});
  const db=await setupDatabase();let app:ReturnType<typeof createApp>|undefined;
  try{
    const f=await arShadowFixture(db);let actor=f.writer;
    app=createApp({pool:db.pool,authenticate:async()=>actor});
    const base='/v1/jobs/'+f.job.id+'/wip-workpaper/native-billing-lines',get=(url:string)=>app!.inject({url,headers:{authorization:'test'}});
    const list=async()=>{const r=await get(base+'/'+day);assert.equal(r.statusCode,200,r.body);return r.json();};
    const empty=await get(base+'/2001-01-01');assert.equal(empty.statusCode,200,empty.body);assert.equal(empty.json().preparations.length,0);
    const invoice=(await list()).preparations[0];
    assert.deepEqual([invoice.reference,invoice.sourceKind,invoice.lineKey,invoice.grossCents,invoice.taxCents,invoice.retainedCents,invoice.eligibleForGrossBilling],
      ['INV-BILLING-1','invoice','roof-progress','50000','4000','0',false]);
    assert.equal(invoice.documents[0].versionId,f.documents[0]!.versionId);assert.deepEqual((await get(invoice.apiPath)).json().lines,[invoice]);
    const credit=(await f.createBilling('credit',f.creditData(f.basis,f.invoice,f.entryData.billingVersionId))).result.record;
    await f.acceptBilling(credit.id);
    const creditLine=(await list()).preparations.find((l:any)=>l.sourceId===credit.id);
    assert.deepEqual([creditLine.grossCents,creditLine.taxCents,creditLine.originalInvoice.versionId],['-10000','-800',invoice.versionId]);
    const entry=(await f.createAr('entry',f.entryData)).result.record;await f.approveAr(entry.id);
    const journal=(await f.postAr(entry.id)).result.journalId;
    const reversal=(await f.createAr('reversal',{...f.entryData,billingId:null,billingVersionId:null,targetJournalId:journal})).result.record;
    await f.approveAr(reversal.id);await f.postAr(reversal.id);
    const report=await list();assert.equal(report.preparations.length,2);
    assert.deepEqual(report.shadowEvents.map((r:any)=>[r.journalKind,r.grossCents,r.taxCents,r.eligibleForGrossBilling]),[['entry','50000','4000',false],['reversal','-50000','-4000',false]]);
    assert.equal(report.shadowEvents[1].targetJournalId,journal);
    assert.deepEqual((await get(report.shadowEvents[1].apiPath)).json().lines,[report.shadowEvents[1]]);
    assert.equal((await get(invoice.apiPath.replace(f.job.id,randomUUID()))).statusCode,404);
    actor={...f.writer,grants:f.writer.grants.filter(g=>g!=='ar-shadow:read')};
    const scoped=await list();assert.equal(scoped.shadowScope,'restricted');assert.deepEqual(scoped.shadowEvents,[]);assert.equal(scoped.preparations.length,2);
    assert.equal((await get(report.shadowEvents[0].apiPath)).statusCode,403);
    actor=f.writer;
    await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'billing:read') WHERE id=$1",[actor.subject]);
    assert.equal((await get(base+'/'+day)).statusCode,403);assert.equal((await get(invoice.apiPath)).statusCode,403);
  }finally{await app?.close();await db.close();}
});
