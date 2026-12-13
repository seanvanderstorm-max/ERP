import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {disbursementFixture} from './helpers/disbursement-fixture.js';
import {disbursementCommand,disbursementRead} from '../src/disbursements/service.js';
import {disbursementManifest} from '../src/disbursements/manifest.js';
import {withScope} from '../src/db/scope.js';
import type {RequestContext} from '../src/auth/context.js';

process.env.ROOF_SHADOW_POSTING = 'synthetic_only';

test('reviewed releases free the held amount exactly once across competing approvals and payment applications', async t => {
  const db = await setupDatabase();
  // Use separate connections so concurrent approvals contend on the real database lock.
  const parallel = new Pool({connectionString:process.env.DATABASE_URL,max:2});
  try {
    // Keep two accounting dates in the same period even when this suite runs on month-end.
    const anchor = new Date();
    anchor.setUTCDate(Math.min(20,anchor.getUTCDate()));
    t.mock.timers.enable({apis:['Date'],now:anchor});
    const f = await disbursementFixture(db,true,{rateBps:1100,agreementReference:'SC-104'});
    const policy = await f.policy();
    const report = async () => await disbursementRead(db.pool,f.writer,'report') as any;
    const bill = async () => (await report()).bills.find((row:any) => row.id === f.bill.id);
    const available = async () => (await bill()).remainingPreparationCents;
    const payment = (await f.create('payment',f.paymentData(policy))).result.record;
    const acceptedPayment = await f.approve(payment.id);
    const funding = {id:payment.id,versionId:acceptedPayment.result.versionId};
    const apply = async (amountCents:string,over:Record<string,string>={}) =>
      (await f.create('application',f.applicationData(policy,funding,[{...f.billPin,amountCents}],over))).result.record;
    const release = async (reference:string,amountCents:string,releaseDate=f.day) =>
      (await f.create('retainage_release',{
        title:'Authorize subcontract retainage release', documents:f.documents,
        policyId:policy.id, policyVersionId:policy.versionId, vendorId:f.vendor.id,
        ...f.billPin, reference, releaseDate, amountCents,
        notes:'Written subcontract authorization for completed work, with attached private evidence.'
      })).result.record;
    const submit = async (record:{id:string}) => {
      await disbursementCommand(db.pool,f.writer,'submit',{reason:'Matched written authorization and amount'},
        'submit-release-'+record.id,record.id,1);
      return f.get(record.id);
    };
    const approve = (p:Pool,record:any,key:string,actor:RequestContext=f.reviewer) =>
      disbursementCommand(p,actor,'accept',{reason:'Independently reviewed the release evidence',sha256:record.sha256},
        key,record.id,record.revision);

    assert.equal(await available(),'4905');
    const existing = await apply('4905');
    await f.approve(existing.id);
    assert.equal(await available(),'0');
    const earliest = (await f.getPayable(f.bill.id)).sha256;
    const followingDay = new Date(anchor.getTime()+86400000);
    t.mock.timers.setTime(followingDay.getTime());
    const releaseDate = followingDay.toISOString().slice(0,10);
    const partial = await submit(await release('AUTH-FIRST','200',releaseDate));
    assert.equal(await available(),'0');
    await assert.rejects(approve(db.pool,partial,'self-release',f.writer),{code:'SEPARATE_REVIEWER_REQUIRED'});
    await approve(db.pool,partial,'accept-first-release');
    assert.equal((await approve(db.pool,partial,'accept-first-release')).replayed,true);
    const partialBill = await bill();
    assert.equal(partialBill.releasedRetainageCents,'200');
    assert.equal(partialBill.outstandingRetainageCents,'345');
    assert.equal(partialBill.payableAfterReleaseCents,'5105');
    assert.equal(partialBill.remainingPreparationCents,'200');
    assert.equal(partialBill.subcontractRetainage.heldCents,'545');
    await assert.rejects(disbursementCommand(db.pool,f.writer,'revise',{reason:'Attempt to change an accepted release'},
      'revise-accepted-release',partial.id,3),{code:'DISBURSEMENT_RELEASE_FINAL'});
    const backdated = await apply('1');
    assert.equal(backdated.packet.calculation.ready,false);
    const over = await apply('201',{applicationDate:releaseDate});
    assert.equal(over.packet.calculation.ready,false);
    const lawful = await apply('200',{applicationDate:releaseDate});
    await f.approve(lawful.id);
    assert.equal(await available(),'0');
    const original = await disbursementRead(db.pool,f.writer,'prepared',{id:existing.id}) as any;
    assert.equal(original.currentCalculation.ready,true);

    // Two independent authorizations reference the same opening hold, and each alone fits.
    const left = await submit(await release('AUTH-COMPETING-A','250',releaseDate));
    const right = await submit(await release('AUTH-COMPETING-B','250',releaseDate));
    const raced = await Promise.allSettled([approve(parallel,left,'race-release-a'),approve(parallel,right,'race-release-b')]);
    assert.equal(raced.filter(r=>r.status==='fulfilled').length,1);
    const blocked = raced.find(r=>r.status==='rejected');
    assert.ok(blocked && ['DISBURSEMENT_NOT_READY','DISBURSEMENT_SOURCES_CHANGED'].includes(blocked.reason.code));
    assert.equal((await bill()).outstandingRetainageCents,'95');
    const excess = await release('AUTH-EXCESS','96',releaseDate);
    await assert.rejects(submit(excess),{code:'DISBURSEMENT_NOT_READY'});

    const final = await submit(await release('AUTH-FINAL','95',releaseDate));
    await approve(db.pool,final,'accept-final-release');
    assert.equal(await available(),'345');
    const lastPayment = await apply('345',{applicationDate:releaseDate});
    await f.approve(lastPayment.id);
    const finalBill = await bill();
    assert.equal(finalBill.outstandingRetainageCents,'0');
    assert.equal(finalBill.releasedRetainageCents,'545');
    assert.equal(finalBill.reservedPreparationCents,'5450');
    assert.equal(finalBill.remainingPreparationCents,'0');
    assert.equal(finalBill.versionId,f.billPin.billVersionId);
    assert.equal((await f.getPayable(f.bill.id)).sha256,earliest);
    assert.equal((await report()).paymentReleased,false);
    const counts = await withScope(db.pool,f.writer,async c=>(await c.query(
      'SELECT (SELECT count(*)::int FROM roof_ops.shadow_journal) AS ap, (SELECT count(*)::int FROM roof_ops.disbursement_shadow_journal) AS supplier, (SELECT count(*)::int FROM roof_ops.commercial_progress_event) AS customer'
    )).rows[0]);
    assert.deepEqual(counts,{ap:1,supplier:0,customer:0});
    await disbursementManifest(db.pool,f.writer);
  } finally {await parallel.end();await db.close();}
});
