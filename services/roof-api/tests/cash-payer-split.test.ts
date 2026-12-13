import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createApp} from '../src/http/app.js';
import {withScope} from '../src/db/scope.js';
import {cashCommand,cashRead} from '../src/cash/service.js';
import {normalizeCash} from '../src/cash/calculation.js';
import {cashShadowFixture} from './helpers/cash-shadow-fixture.js';
import {setupDatabase} from './helpers/database.js';

test('two named payers, a legacy receipt and a credit share one retained invoice capacity',async()=>{
 const old=process.env.ROOF_AR_SHADOW_POSTING;
 process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';
 const db=await setupDatabase();
 try{
  const f=await cashShadowFixture(db);
  const app=createApp({pool:db.pool,authenticate:async()=>f.writer});
  try{
   const report=async()=>{const r=await app.inject('/v1/cash-preparation/invoices/'+f.invoice.id+'/payer-split');assert.equal(r.statusCode,200,r.body);return r.json();};
   const legacy=await report();
   assert.equal(legacy.totals.unattributedCents,'30000');
   assert.equal(legacy.totals.creditCents,'10800');assert.equal(legacy.invoice.amountCents,'54000');
   const receipts=new Map<string,{id:string;versionId:string;data:any}>();
   for(const [role,name,fundsStage,amount] of [['carrier','Synthetic carrier','reported_received','9000'],['homeowner','Synthetic owner','reported_deposited','6200'],['other','Synthetic held payment','reported_held','2000'],['other','Synthetic unknown payer','unknown','1000']] as const){
    const data={...f.receiptData(f.cashPolicy,name,amount),payer:{role,name,fundsStage}};
    const r=(await f.createCash('receipt',data,'split-receipt-'+name)).result.record,a=await f.acceptCash(r.id);
    receipts.set(name,{id:r.id,versionId:a.result.versionId,data});
   }
   const carrier=receipts.get('Synthetic carrier')!,homeowner=receipts.get('Synthetic owner')!;
   for(const [source,amount] of [[carrier,'7000'],[homeowner,'4200']] as const){
    const appData=f.applicationData(f.cashPolicy,source,'APPLY-'+source.id,amount);
    const a=(await f.createCash('application',appData,'split-app-'+source.id)).result.record;await f.acceptCash(a.id);
   }
   const out=await report();
   assert.deepEqual(out.totals,{carrierCents:'7000',homeownerCents:'4200',otherCents:'0',unattributedCents:'30000',creditCents:'10800',reservedCents:'52000',remainingCents:'2000'});
   assert.equal(out.invoice.customerId,f.job.customerId);assert.equal(out.allocations.length,4);
   assert.equal(out.bankClearanceVerified,false);assert.equal(out.financialEffect,'none');
   const cashReport:any=await cashRead(db.pool,f.writer,'report');
   assert.equal(cashReport.receipts.find((r:any)=>r.id===carrier.id).payer.name,'Synthetic carrier');
   const shadow=await f.prepareShadowPolicy();
   for(const name of ['Synthetic held payment','Synthetic unknown payer']){
    const held=receipts.get(name)!;
    await assert.rejects(f.createCash('application',f.applicationData(f.cashPolicy,held,'BAD-'+held.id,'100'),'bad-'+held.id),{code:'CASH_FUNDS_RESTRICTED'});
    await assert.rejects(f.createShadow('entry',f.shadowEntry(shadow,held)),{code:'CASH_FUNDS_RESTRICTED'});
   }
   const over=(await f.createCash('application',f.applicationData(f.cashPolicy,homeowner,'OVER-CAPACITY','2001'),'split-over')).result.record;
   await assert.rejects(f.acceptCash(over.id),{code:'CASH_NOT_READY'});
   await cashCommand(db.pool,f.writer,'revise',{reason:'Document updated wording'},'split-revise',carrier.id,3);
   const update=(data:any,key:string)=>cashCommand(db.pool,f.writer,'update',{data},key,carrier.id,4);
   const {payer,...missing}=carrier.data;
   await assert.rejects(update(missing,'remove-payer'),{code:'CASH_PAYER_RETAINED'});
   await assert.rejects(update({...carrier.data,payer:{...payer,role:'homeowner'}},'relabel-source'),{code:'CASH_PAYER_RESERVED'});
   await assert.rejects(update({...carrier.data,payer:{...payer,fundsStage:'reported_held'}},'put-on-hold'),{code:'CASH_PAYER_RESERVED'});
   await update({...carrier.data,payer:{...payer,fundsStage:'reported_available'}},'updated-funds-stage');
   const pending=await report();assert.equal(pending.allocations.find((v:any)=>v.fundingId===carrier.id).isCurrentFundingVersion,false);
   await f.acceptCash(carrier.id,5,'accept-stage-correction');
   const corrected=await report(),historical=corrected.allocations.find((v:any)=>v.fundingId===carrier.id);
   assert.equal(historical.fundingVersionId,carrier.versionId);assert.equal(historical.payer.fundsStage,'reported_received');
   assert.equal(historical.isCurrentFundingVersion,false);assert.deepEqual(corrected.totals,out.totals);
   assert.throws(()=>normalizeCash('receipt',{...carrier.data,payer:{...payer,extra:'bad'}}));
   assert.throws(()=>normalizeCash('receipt',{...carrier.data,payer:{...payer,name:'\n'}}));
   // An accepted-history linkage damaged by the fixture owner must fail closed.
   await withScope(db.owner,f.writer,c=>c.query(`UPDATE roof_ops.cash_version v SET snapshot=jsonb_set(v.snapshot,'{data,allocations}','[]'::jsonb)
    FROM roof_ops.cash_record r WHERE r.id=$1 AND v.record_id=r.id AND v.number=r.effective_revision`,[historical.applicationId]));
   const damaged=await app.inject('/v1/cash-preparation/invoices/'+f.invoice.id+'/payer-split');
   assert.equal(damaged.statusCode,503,damaged.body);
   await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'cash:read') WHERE id=$1",[f.writer.subject]);
   assert.equal((await app.inject('/v1/cash-preparation/invoices/'+f.invoice.id+'/payer-split')).statusCode,403);
   assert.equal(await withScope(db.owner,f.writer,async c=>(await c.query('SELECT count(*)::int n FROM roof_ops.cash_shadow_journal')).rows[0].n),0);
  }finally{await app.close();}
 }finally{
  await db.close();if(old===undefined)delete process.env.ROOF_AR_SHADOW_POSTING;else process.env.ROOF_AR_SHADOW_POSTING=old;
 }
});
