import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {authenticateTest} from './helpers/principals.js';
import {createApp} from '../src/http/app.js';
import {createRecord} from '../src/commands/receipt.js';
import {databaseEnvironment} from '../src/config.js';
import {verifyRestore} from '../scripts/verify-restore.js';
import {shadowFixture} from './helpers/shadow-fixture.js';
import {financeCommand} from '../src/finance/service.js';
import {disbursementCommand as command,disbursementRead as read} from '../src/disbursements/service.js';
import {disbursementManifest} from '../src/disbursements/manifest.js';
import {withScope} from '../src/db/scope.js';
import {payableClaimsCents} from '../src/disbursements/calculation.js';
process.env.ROOF_SHADOW_POSTING='synthetic_only';

/** A posted supplier bill (5,450 cents) plus a chart that also declares a bank account. */
async function fixture(db:any,post=true){const f=await shadowFixture(db),day=f.sourceData.accountingDate;
 if(post){const e=(await f.createShadow('entry',f.entryData,'ap-entry')).result.record;await f.approveShadow(e.id,1,'ap-entry');await f.postShadow(e.id);}
 const chart:any=await f.getFinance(f.foundation.chart.id),chartData={...chart.data,accounts:[...chart.data.accounts,{code:'1000-BANK',name:'Declared operating bank',type:'asset',control:'bank',active:true,postable:true,parentCode:null}]};
 await financeCommand(db.pool,f.writer,'revise',{reason:'Declare bank preparation control'},'d-chart-revise',chart.id,chart.revision);await financeCommand(db.pool,f.writer,'update',{data:chartData},'d-chart-update',chart.id,chart.revision+1);const ca=await f.acceptFinance(chart.id,chart.revision+2,'d-chart');
 const fd=f.foundation,policyData=(over:any={})=>({title:'Supplier payment preparation policy',documents:f.documents,profileId:fd.profile.id,profileVersionId:fd.profile.versionId,chartId:fd.chart.id,chartVersionId:ca.result.versionId,periodId:fd.period.id,periodVersionId:fd.period.versionId,bankAccountCode:'1000-BANK',apAccountCode:'2000-AP',paymentTreatment:'unapplied_preparation',applicationTreatment:'preparation_only',authority:'Independent synthetic controller declares supplier payment preparation only; nothing is paid or posted',...over});
 const create=(kind:string,data:any,key=kind+'-'+crypto.randomUUID())=>command(db.pool,f.writer,'create',{kind,data},key),get=(id:string)=>read(db.pool,f.writer,'get',{id}) as Promise<any>;
 async function approve(id:string,revision=1){await command(db.pool,f.writer,'submit',{reason:'Exact supplier payment evidence ready'},'d-submit-'+id+'-'+revision,id,revision);const r=await get(id);return command(db.pool,f.reviewer,'accept',{reason:'Independent supplier payment preparation review',sha256:r.sha256},'d-accept-'+id+'-'+revision,id,r.revision);}
 async function policy(){const r=(await create('policy',policyData())).result.record,a=await approve(r.id);return {id:r.id,versionId:a.result.versionId};}
 const paymentData=(p:any,over:any={})=>({title:'Check to supplier',documents:f.documents,policyId:p.id,policyVersionId:p.versionId,vendorId:f.vendor.id,reference:'pay-1001',externalReference:'chk 5001',paymentDate:day,method:'check',amountCents:'6000',observation:'documented_reference',clearingStatus:'not_verified',notes:'Observed check stub only',...over});
 const applicationData=(p:any,funding:any,allocations:any[],over:any={})=>({title:'Apply payment to bill',documents:f.documents,policyId:p.id,policyVersionId:p.versionId,vendorId:f.vendor.id,reference:'app-'+crypto.randomUUID().slice(0,8),applicationDate:day,fundingKind:'payment',fundingId:funding.id,fundingVersionId:funding.versionId,allocations,notes:'Proposed only',...over});
 const billPin={billId:f.bill.id,billVersionId:f.entryData.payableVersionId};
 return {...f,day,policyData,create,get,approve,policy,paymentData,applicationData,billPin};}

test('supplier payment routes are present behind authentication',async()=>{const db=await setupDatabase(),app=createApp({pool:db.pool,authenticate:authenticateTest});try{assert.notEqual((await app.inject('/v1/supplier-payments')).statusCode,404);assert.equal((await app.inject('/v1/supplier-payments')).statusCode,401);assert.equal((await app.inject('/v1/supplier-payments/report')).statusCode,401);}finally{await app.close();await db.close();}});

test('policy needs a declared bank asset, an A/P liability control and explicit preparation treatments',async()=>{const db=await setupDatabase();try{const f=await fixture(db);
 const unconfigured=(await f.create('policy',f.policyData({paymentTreatment:'unconfigured'}))).result.record;assert.equal(unconfigured.packet.calculation.ready,false);await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Try'},'p-unconf',unconfigured.id,1),{code:'DISBURSEMENT_NOT_READY'});
 await assert.rejects(f.create('policy',f.policyData({title:'Second live policy on the same bank account'})),{code:'DUPLICATE_RECORD'});await command(db.pool,f.writer,'void',{reason:'Superseded'},'p-void-1',unconfigured.id,1);
 const wrongBank=(await f.create('policy',f.policyData({bankAccountCode:'5000-MATERIALS'}))).result.record;assert.equal(wrongBank.packet.calculation.checks.find((c:any)=>c.key==='bank').status,'blocked');await command(db.pool,f.writer,'void',{reason:'Superseded'},'p-void-2',wrongBank.id,1);
 const wrongAp=(await f.create('policy',f.policyData({apAccountCode:'1000-BANK',title:'Wrong AP'}))).result.record;assert.equal(wrongAp.packet.calculation.checks.find((c:any)=>c.key==='ap').status,'blocked');await command(db.pool,f.writer,'void',{reason:'Superseded'},'p-void-3',wrongAp.id,1);
 const p=await f.policy();assert.ok(p.versionId);const r=await f.get(p.id);assert.equal(r.state,'accepted');assert.equal(r.packet.paymentReleased,false);assert.equal(r.packet.financialEffect,'none');}finally{await db.close();}});

test('payments record an observed reference only, never cleared funds, and their accepted amounts cannot shrink',async()=>{const db=await setupDatabase();try{const f=await fixture(db),p=await f.policy();
 await assert.rejects(f.create('payment',f.paymentData(p,{clearingStatus:'cleared'})),{code:'INVALID_DISBURSEMENT'});await assert.rejects(f.create('payment',f.paymentData(p,{amountCents:'60.00'})),{code:'INVALID_DISBURSEMENT'});
 await assert.rejects(f.create('payment',f.paymentData(p,{vendorId:crypto.randomUUID()})),{code:'DISBURSEMENT_VENDOR'});
 const pay=(await f.create('payment',f.paymentData(p))).result.record;assert.equal(pay.data.reference,'PAY-1001');assert.equal(pay.data.externalReference,'CHK 5001');assert.equal(pay.packet.calculation.bankClearanceVerified,false);await f.approve(pay.id);
 await assert.rejects(f.create('payment',f.paymentData(p,{externalReference:'CHK 9999'})));await assert.rejects(f.create('payment',f.paymentData(p,{reference:'PAY-2002'})));
 const cur=await f.get(pay.id);await command(db.pool,f.writer,'revise',{reason:'Correct amount'},'pay-revise',pay.id,cur.revision);await assert.rejects(command(db.pool,f.writer,'update',{data:f.paymentData(p,{amountCents:'5000'})},'pay-shrink',pay.id,cur.revision+1),{code:'DISBURSEMENT_CLAIM_RETAINED'});
 await assert.rejects(command(db.pool,f.writer,'update',{data:f.paymentData(p,{reference:'PAY-OTHER'})},'pay-identity',pay.id,cur.revision+1),{code:'DISBURSEMENT_IDENTITY_FROZEN'});}finally{await db.close();}});

test('applications allocate exact cents to posted bills without over-applying the bill or the payment',async()=>{const db=await setupDatabase();try{const f=await fixture(db),p=await f.policy(),pay=(await f.create('payment',f.paymentData(p))).result.record,pa=await f.approve(pay.id),funding={id:pay.id,versionId:pa.result.versionId};
 const a=(await f.create('application',f.applicationData(p,funding,[{...f.billPin,amountCents:'5000'}]))).result.record,c=a.packet.calculation;assert.equal(c.ready,true);assert.equal(c.totalCents,'5000');assert.equal(c.fundingRemainingPreparationCents,'1000');assert.equal(c.allocations[0].remainingPreparationCents,'450');assert.equal(a.packet.bills[0].amountCents,'5450');assert.equal(a.packet.bills[0].vendorId,f.vendor.id);assert.ok(a.packet.bills[0].journal.id);await f.approve(a.id);
 const over=(await f.create('application',f.applicationData(p,funding,[{...f.billPin,amountCents:'451'}]))).result.record;assert.equal(over.packet.calculation.ready,false);assert.equal(over.packet.calculation.checks.find((x:any)=>x.key==='bill:'+f.bill.id).status,'blocked');await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Try'},'over-submit',over.id,1),{code:'DISBURSEMENT_NOT_READY'});
 const fits=(await f.create('application',f.applicationData(p,funding,[{...f.billPin,amountCents:'450'}]))).result.record;assert.equal(fits.packet.calculation.ready,true);assert.equal(fits.packet.calculation.fundingRemainingPreparationCents,'550');
 const rep:any=await read(db.pool,f.writer,'report');const bill=rep.bills.find((b:any)=>b.id===f.bill.id);assert.equal(bill.reservedPreparationCents,'5000');assert.equal(bill.remainingPreparationCents,'450');assert.equal(bill.sourceStatus,'current_version_posted');assert.equal(rep.payments[0].remainingPreparationCents,'1000');assert.equal(rep.paymentReleased,false);assert.equal(rep.billsSettled,false);
 const cur=await f.get(a.id);await command(db.pool,f.writer,'revise',{reason:'Try to remove'},'app-revise',a.id,cur.revision);await assert.rejects(command(db.pool,f.writer,'update',{data:{...a.data,allocations:[{...f.billPin,amountCents:'4000'}]}},'app-shrink',a.id,cur.revision+1),{code:'DISBURSEMENT_CLAIM_RETAINED'});}finally{await db.close();}});

test('a bill without an active AP posting cannot be allocated',async()=>{const db=await setupDatabase();try{const f=await fixture(db,false),p=await f.policy(),pay=(await f.create('payment',f.paymentData(p))).result.record,pa=await f.approve(pay.id);
 await assert.rejects(f.create('application',f.applicationData(p,{id:pay.id,versionId:pa.result.versionId},[{...f.billPin,amountCents:'100'}])),{code:'DISBURSEMENT_POSTED_SOURCE'});
 const rep:any=await read(db.pool,f.writer,'report');assert.equal(rep.bills.find((b:any)=>b.id===f.bill.id).sourceStatus,'posting_not_current');}finally{await db.close();}});

test('independent exact-hash review, private prepared export and A/P-gated access',async()=>{const db=await setupDatabase();try{const f=await fixture(db),p=await f.policy(),pay=(await f.create('payment',f.paymentData(p))).result.record;
 await command(db.pool,f.writer,'submit',{reason:'Ready'},'rev-submit',pay.id,1);const cur=await f.get(pay.id);await assert.rejects(command(db.pool,f.writer,'accept',{reason:'Self',sha256:cur.sha256},'rev-self',pay.id,cur.revision),{code:'SEPARATE_REVIEWER_REQUIRED'});await assert.rejects(command(db.pool,f.reviewer,'accept',{reason:'Wrong hash',sha256:'0'.repeat(64)},'rev-hash',pay.id,cur.revision),{code:'PREVIEW_CONFLICT'});await command(db.pool,f.reviewer,'accept',{reason:'Independent',sha256:cur.sha256},'rev-ok',pay.id,cur.revision);
 const prepared:any=await read(db.pool,f.writer,'prepared',{id:pay.id});assert.equal(prepared.status,'prepared_only');assert.equal(prepared.postingAuthorized,false);assert.equal(prepared.financialEffect,'none');
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'shadow:read') WHERE id=$1",[f.writer.subject]);await assert.rejects(read(db.pool,f.writer,'list'),{code:'FORBIDDEN'});}finally{await db.close();}});

test('recovery re-derives supplier payment history and detects tampering; coherent restore replays commands',async()=>{const db=await setupDatabase();try{const f=await fixture(db),p=await f.policy(),pay=(await f.create('payment',f.paymentData(p),'restore-pay')).result.record,pa=await f.approve(pay.id);const a=(await f.create('application',f.applicationData(p,{id:pay.id,versionId:pa.result.versionId},[{...f.billPin,amountCents:'5000'}],{reference:'APP-RESTORE'}))).result.record;await f.approve(a.id);
 const m:any=await disbursementManifest(db.pool,f.writer);assert.equal(m.records.length,3);
 const request:any={kind:'jobs',key:'disbursement-restore-job',payload:{branchId:f.job.branchId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'DISB-REPLAY',name:'Synthetic supplier payment restore replay',state:'draft'}};await createRecord(db.pool,f.ctx,request);
 const result=await verifyRestore({context:f.writer,replayContext:f.ctx,request,replaceSyntheticSchema:true});assert.equal(result.disbursementMatch,true);assert.equal(result.disbursementRecords,3);
 const cfg=databaseEnvironment(),url=new URL(cfg.databaseUrl);url.pathname='/roof_phase2a_restore';const restored=new Pool({connectionString:url.toString()});try{const replay=await command(restored,f.writer,'create',{kind:'payment',data:f.paymentData(p)},'restore-pay');assert.equal(replay.replayed,true);assert.equal(replay.result.record.id,pay.id);}finally{await restored.end();}
 await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.disbursement_version SET snapshot=jsonb_set(snapshot,'{packet,calculation,totalCents}','\"1\"') WHERE record_id=$1 AND number=1",[a.id]));await assert.rejects(disbursementManifest(db.pool,f.writer),{code:'DISBURSEMENT_INTEGRITY'});}finally{await db.close();}});

test('pure rule: accepted claims against a payable count bill allocations and credit funding separately',()=>{const apps=[{fundingKind:'payment',fundingId:'p1',allocations:[{billId:'b1',amountCents:'500'},{billId:'b2',amountCents:'70'}]},{fundingKind:'credit',fundingId:'c1',allocations:[{billId:'b1',amountCents:'30'}]}];
 assert.equal(payableClaimsCents(apps,'b1','bill'),530n);assert.equal(payableClaimsCents(apps,'b2','bill'),70n);assert.equal(payableClaimsCents(apps,'c1','credit'),30n);assert.equal(payableClaimsCents(apps,'b1','credit'),0n);});

