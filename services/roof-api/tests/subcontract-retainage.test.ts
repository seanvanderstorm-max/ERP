import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {disbursementFixture} from './helpers/disbursement-fixture.js';
import {payableFixture} from './helpers/payable-fixture.js';
import {disbursementCommand,disbursementRead} from '../src/disbursements/service.js';
import {disbursementManifest} from '../src/disbursements/manifest.js';
import {payableCommand} from '../src/payables/service.js';
import {withScope} from '../src/db/scope.js';

process.env.ROOF_SHADOW_POSTING='synthetic_only';
const terms={rateBps:1100,agreementReference:'SC-104'};

test('subcontract hold survives successive supplier payment applications and exact command replay',async()=>{
  const db=await setupDatabase();
  try {
    const f=await disbursementFixture(db,true,terms);
    const calc=f.bill.packet.calculation;
    assert.equal(calc.totalCents,'5450');
    assert.equal(calc.lines[0].category,'subcontract');
    const hold={...terms,eligibleCents:'4950',heldCents:'545',payableNowCents:'4905'};
    assert.deepEqual(calc.subcontractRetainage,hold);
    assert.equal(calc.rows.find((row:any)=>row.component==='ap_control').creditCents,'5450');
    const policy=await f.policy();
    const report=async()=>await disbursementRead(db.pool,f.writer,'report') as any;
    const firstReport=await report();
    assert.deepEqual(firstReport.bills[0].subcontractRetainage,hold);
    assert.equal(firstReport.bills[0].remainingPreparationCents,'4905');
    async function payment(ref:string,amountCents:string){
      const created=await f.create('payment',f.paymentData(policy,{reference:'PAY-'+ref,externalReference:'CHECK-'+ref,amountCents}));
      const accepted=await f.approve(created.result.record.id);
      return {id:created.result.record.id,versionId:accepted.result.versionId};
    }
    const first=await payment('ONE','3000'), second=await payment('TWO','3000');
    const firstData=f.applicationData(policy,first,[{...f.billPin,amountCents:'3000'}]);
    const application=(await f.create('application',firstData,'subcontract-part-one')).result.record;
    await f.approve(application.id);
    assert.equal((await f.create('application',firstData,'subcontract-part-one')).replayed,true);
    assert.equal((await report()).bills[0].remainingPreparationCents,'1905');

    const over=(await f.create('application',f.applicationData(policy,second,[{...f.billPin,amountCents:'1906'}]))).result.record;
    assert.equal(over.packet.calculation.ready,false);
    await assert.rejects(disbursementCommand(db.pool,f.writer,'submit',{reason:'Test one cent over the payable balance'},'deny-extra-cent',over.id,1),{code:'DISBURSEMENT_NOT_READY'});
    const last=(await f.create('application',f.applicationData(policy,second,[{...f.billPin,amountCents:'1905'}]))).result.record;
    await f.approve(last.id);
    const finalReport=await report();
    assert.deepEqual(finalReport.bills[0].subcontractRetainage,hold);
    assert.equal(finalReport.bills[0].reservedPreparationCents,'4905');
    assert.equal(finalReport.bills[0].remainingPreparationCents,'0');
    assert.equal(finalReport.paymentReleased,false);
    assert.equal(finalReport.postedToLedger,false);
    assert.equal(finalReport.billsSettled,false);
    const counts=await withScope(db.pool,f.writer,async c=>(await c.query('SELECT (SELECT count(*)::int FROM roof_ops.shadow_journal) AS ap, (SELECT count(*)::int FROM roof_ops.disbursement_shadow_journal) AS supplier, (SELECT count(*)::int FROM roof_ops.commercial_progress_event) AS customer')).rows[0]);
    assert.deepEqual(counts,{ap:1,supplier:0,customer:0});
    await disbursementManifest(db.pool,f.writer);
  } finally {await db.close();}
});

test('material-only bills keep their full capacity and cannot acquire an ineligible subcontract hold',async()=>{
  const db=await setupDatabase();
  try {
    const f=await payableFixture(db), tax=await f.prepareTax(), data=f.payableData(tax);
    const bill=(await f.createPayable('bill',data)).result.record;
    assert.equal(bill.packet.calculation.totalCents,'5450');
    assert.equal(bill.packet.calculation.subcontractRetainage,undefined);
    const updated=await payableCommand(db.pool,f.writer,'update',{data:{...data,subcontractRetainage:terms}},'propose-ineligible-hold',bill.id,1);
    assert.equal(updated.result.record.packet.calculation.ready,false);
    await assert.rejects(payableCommand(db.pool,f.writer,'submit',{reason:'Check non-subcontract source'},'deny-material-hold',bill.id,2),{code:'PAYABLE_NOT_READY'});
  } finally {await db.close();}
});

test('a bill correction cannot release an independently accepted hold',async()=>{
  const db=await setupDatabase();
  try {
    const f=await payableFixture(db,false,'accrual',true),tax=await f.prepareTax();
    const original={...f.payableData(tax),subcontractRetainage:terms};
    const created=(await f.createPayable('bill',original)).result.record;
    await f.acceptPayable(created.id);
    await payableCommand(db.pool,f.writer,'revise',{reason:'Review requested lower subcontract hold'},'bill-hold-revise',created.id,3);
    await payableCommand(db.pool,f.writer,'update',{data:{...original,subcontractRetainage:{...terms,rateBps:1000}}},'bill-hold-lower',created.id,4);
    await assert.rejects(f.acceptPayable(created.id,5,'bill-hold-correction'),{code:'PAYABLE_RETAINAGE_RETAINED'});
    const report=await disbursementRead(db.pool,f.writer,'report') as any;
    assert.equal(report.bills[0].subcontractRetainage.heldCents,'545');
    assert.equal(report.bills[0].sourceStatus,'pending_correction');
    assert.equal(report.bills[0].remainingPreparationCents,'4905');
  } finally {await db.close();}
});
