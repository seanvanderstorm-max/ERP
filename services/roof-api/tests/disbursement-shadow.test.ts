import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {authenticateTest} from './helpers/principals.js';
import {createApp} from '../src/http/app.js';
import {createRecord} from '../src/commands/receipt.js';
import {databaseEnvironment} from '../src/config.js';
import {verifyRestore} from '../scripts/verify-restore.js';
import {disbursementFixture} from './helpers/disbursement-fixture.js';
import {disbursementShadowCommand as command,disbursementShadowRead as read} from '../src/disbursement-shadow/service.js';
import {disbursementShadowManifest} from '../src/disbursement-shadow/manifest.js';
import {disbursementShadowLines} from '../src/disbursement-shadow/packet.js';
import {disbursementCommand as dCommand,disbursementRead as dRead} from '../src/disbursements/service.js';
import {shadowRead,shadowCommand as sCommand} from '../src/shadow/service.js';
import {withScope} from '../src/db/scope.js';
process.env.ROOF_SHADOW_POSTING='synthetic_only';process.env.ROOF_DISBURSEMENT_SHADOW_POSTING='synthetic_only';

/** Accepted 6A payment (6,000) and an application of 5,000 to the posted 5,450 bill, plus a chart with an unapplied-payments asset. */
async function fixture(db:any){const f=await disbursementFixture(db);
 const p=await f.policy(),pay=(await f.create('payment',f.paymentData(p))).result.record,pa=await f.approve(pay.id),paymentPin={id:pay.id,versionId:pa.result.versionId};
 const app=(await f.create('application',f.applicationData(p,paymentPin,[{...f.billPin,amountCents:'5000'}]))).result.record,aa=await f.approve(app.id),applicationPin={id:app.id,versionId:aa.result.versionId};
 const fd=f.foundation,policyData=(over:any={})=>({title:'Synthetic supplier payment posting policy',documents:f.documents,profileId:fd.profile.id,profileVersionId:fd.profile.versionId,chartId:fd.chart.id,chartVersionId:f.chartVersionId,periodId:fd.period.id,periodVersionId:fd.period.versionId,purpose:'synthetic_supplier_payment',enabled:true,authority:'Independent synthetic controller declares bank-to-unapplied payment recognition and bill allocation only; nothing is paid',bankAccountCode:'1000-BANK',apAccountCode:'2000-AP',unappliedAccountCode:'1300-UNAPPLIED-PAY',paymentTreatment:'bank_to_unapplied',applicationTreatment:'unapplied_to_ap_and_credit_transfer',...over});
 const create=(kind:string,data:any,key=kind+'-'+crypto.randomUUID())=>command(db.pool,f.writer,'create',{kind,data},key),get=(id:string)=>read(db.pool,f.writer,'get',{id}) as Promise<any>;
 async function approve(id:string,revision=1,key=id){await command(db.pool,f.writer,'submit',{reason:'Exact posting evidence ready'},key+'-submit',id,revision);const r=await get(id);return command(db.pool,f.reviewer,'accept',{reason:'Independent exact synthetic posting review',sha256:r.sha256},key+'-accept',id,r.revision);}
 async function post(id:string,key='post-'+id){const r=await get(id);return command(db.pool,f.writer,'post',{reason:'Explicit local synthetic post only',sha256:r.sha256},key,id,r.revision);}
 async function preparePolicy(){const r=(await create('policy',policyData())).result.record,a=await approve(r.id);return {id:r.id,versionId:a.result.versionId};}
 const entry=(policy:any,source:any,over:any={})=>({title:'Exact synthetic supplier payment posting request',documents:f.documents,policyId:policy.id,policyVersionId:policy.versionId,disbursementId:source.id,disbursementVersionId:source.versionId,targetJournalId:null,accountingDate:f.day,...over});
 const reversal=(policy:any,targetJournalId:string)=>({...entry(policy,{id:null,versionId:null}),title:'Linked synthetic reversal',targetJournalId});
 const recordPost=async(policy:any,source:any,key:string=crypto.randomUUID())=>{const r=(await create('entry',entry(policy,source),'e-'+key)).result.record;await approve(r.id,1,'e-'+key);return post(r.id,'p-'+key);};
 return {...f,paymentPin,applicationPin,policyData,create,get,approve,post,preparePolicy,entry,reversal,recordPost};}

test('supplier payment shadow routes are present behind authentication',async()=>{const db=await setupDatabase(),app=createApp({pool:db.pool,authenticate:authenticateTest});try{assert.notEqual((await app.inject('/v1/supplier-payment-shadow')).statusCode,404);assert.equal((await app.inject('/v1/supplier-payment-shadow')).statusCode,401);assert.equal((await app.inject('/v1/supplier-payment-shadow/report')).statusCode,401);}finally{await app.close();await db.close();}});

test('empty report exposes zero movement, unknown openings and no production posting',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r:any=await read(db.pool,f.writer,'report');assert.equal(r.journalCount,0);assert.equal(r.purpose,'synthetic_supplier_payment');assert.equal(r.paymentReleased,false);assert.equal(r.productionPosting,false);assert.equal(r.openingBalancesEstablished,false);assert.equal(r.tieOut.matched,true);const s:any=await read(db.pool,f.writer,'settings');assert.equal(s.syntheticPostingEnabled,true);assert.equal(s.productionPosting,false);}finally{await db.close();}});

test('policy needs distinct bank asset, unapplied asset and A/P liability controls and explicit enabled treatments',async()=>{const db=await setupDatabase();try{const f=await fixture(db);
 await assert.rejects(f.create('policy',f.policyData({unappliedAccountCode:'1000-BANK'})),{code:'DISBURSEMENT_SHADOW_ACCOUNT'});await assert.rejects(f.create('policy',f.policyData({unappliedAccountCode:'2000-AP'})),{code:'DISBURSEMENT_SHADOW_ACCOUNT'});await assert.rejects(f.create('policy',f.policyData({apAccountCode:'5000-MATERIALS'})),{code:'DISBURSEMENT_SHADOW_ACCOUNT'});
 const off=(await f.create('policy',f.policyData({paymentTreatment:'unconfigured'}))).result.record;await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Try'},'off-submit',off.id,1),{code:'DISBURSEMENT_SHADOW_TREATMENT'});await command(db.pool,f.writer,'void',{reason:'Superseded'},'off-void',off.id,1);
 const p=await f.preparePolicy();const r=await f.get(p.id);assert.equal(r.state,'accepted');assert.equal(r.packet.paymentReleased,false);assert.deepEqual(r.packet.policyData,{bankAccountCode:'1000-BANK',apAccountCode:'2000-AP',unappliedAccountCode:'1300-UNAPPLIED-PAY',paymentTreatment:'bank_to_unapplied',applicationTreatment:'unapplied_to_ap_and_credit_transfer'});}finally{await db.close();}});

test('payment recognition credits bank and debits unapplied; application debits bill A/P and credits unapplied; books tie out and preparation is unchanged',async()=>{const db=await setupDatabase();try{const f=await fixture(db),p=await f.preparePolicy();
 const before:any=await dRead(db.pool,f.writer,'report');
 const payPost=await f.recordPost(p,f.paymentPin);const j1=(await read(db.pool,f.writer,'report')) as any;assert.equal(j1.journalCount,1);assert.equal(j1.bankMovementCreditCents,'6000');assert.equal(j1.unappliedMovementDebitCents,'6000');assert.equal(j1.apMovementDebitCents,'0');assert.equal(j1.tieOut.matched,true);
 const rows=j1.activity[0].rows;assert.equal(rows.length,2);assert.deepEqual(rows.map((r:any)=>[r.component,r.accountCode,r.debitCents,r.creditCents]),[['unapplied','1300-UNAPPLIED-PAY','6000','0'],['bank','1000-BANK','0','6000']]);assert.equal(rows[0].vendorId,f.vendor.id);
 await f.recordPost(p,f.applicationPin);const j2:any=await read(db.pool,f.writer,'report');assert.equal(j2.journalCount,2);assert.equal(j2.apMovementDebitCents,'5000');assert.equal(j2.unappliedMovementDebitCents,'1000');assert.equal(j2.paymentApplicationCents,'5000');assert.equal(j2.tieOut.matched,true);assert.equal(j2.debitCents,j2.creditCents);
 const app=j2.activity[1];assert.equal(app.paymentPosting.id,payPost.result.journalId);assert.deepEqual(app.rows.map((r:any)=>[r.component,r.debitCents,r.creditCents,r.billId===f.bill.id]),[['bill_ap','5000','0',true],['unapplied','0','5000',true]]);assert.ok(app.rows[0].apJournalId);
 const v=j2.vendors.find((x:any)=>x.vendorId===f.vendor.id);assert.equal(v.apMovementDebitCents,'5000');assert.equal(v.bankMovementCreditCents,'6000');assert.equal(v.openingBalanceKnown,false);
 assert.equal(j2.sourceStatus.filter((s:any)=>s.status==='current_version_posted').length,2);
 const after:any=await dRead(db.pool,f.writer,'report');assert.deepEqual(after,before);
 const ap:any=await shadowRead(db.pool,f.writer,'report');assert.equal(ap.journalCount,1);}finally{await db.close();}});

test('application posting requires the exact active funding payment posted first, and posting needs the synthetic runtime',async()=>{const db=await setupDatabase();try{const f=await fixture(db),p=await f.preparePolicy();
 await assert.rejects(f.create('entry',f.entry(p,f.applicationPin)),{code:'DISBURSEMENT_SHADOW_PAYMENT_REQUIRED'});
 await f.recordPost(p,f.paymentPin);const r=(await f.create('entry',f.entry(p,f.applicationPin))).result.record;await f.approve(r.id,1,'ok');
 process.env.ROOF_DISBURSEMENT_SHADOW_POSTING='';try{await assert.rejects(f.post(r.id),{code:'DISBURSEMENT_SHADOW_DISABLED'});}finally{process.env.ROOF_DISBURSEMENT_SHADOW_POSTING='synthetic_only';}
 const cur=await f.get(r.id);await assert.rejects(command(db.pool,f.writer,'post',{reason:'Self',sha256:'0'.repeat(64)},'bad-hash',r.id,cur.revision),{code:'PREVIEW_CONFLICT'});const posted=await f.post(r.id);assert.ok(posted.result.journalId);
 await assert.rejects(command(db.pool,f.writer,'revise',{reason:'Edit posted'},'edit-posted',r.id,cur.revision+1),{code:'DISBURSEMENT_SHADOW_IMMUTABLE'});
 await assert.rejects(f.recordPost(p,f.applicationPin),{code:'DISBURSEMENT_SHADOW_ALREADY_POSTED'});}finally{await db.close();}});

test('independent exact-hash approval: the preparer cannot accept, and stale evidence is refused',async()=>{const db=await setupDatabase();try{const f=await fixture(db),p=await f.preparePolicy(),r=(await f.create('entry',f.entry(p,f.paymentPin))).result.record;
 await command(db.pool,f.writer,'submit',{reason:'Ready'},'ia-submit',r.id,1);const cur=await f.get(r.id);await assert.rejects(command(db.pool,f.writer,'accept',{reason:'Self',sha256:cur.sha256},'ia-self',r.id,cur.revision),{code:'SEPARATE_REVIEWER_REQUIRED'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'disbursement-shadow:post') WHERE id=$1",[f.writer.subject]);await command(db.pool,f.reviewer,'accept',{reason:'Independent',sha256:cur.sha256},'ia-ok',r.id,cur.revision);await assert.rejects(f.post(r.id),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'shadow:read') WHERE id=$1",[f.writer.subject]);await assert.rejects(read(db.pool,f.writer,'list'),{code:'FORBIDDEN'});}finally{await db.close();}});

test('linked reversal swaps rows exactly; applications must reverse before their payment; replacement needs a new accepted version',async()=>{const db=await setupDatabase();try{const f=await fixture(db),p=await f.preparePolicy(),payPost=await f.recordPost(p,f.paymentPin),appPost=await f.recordPost(p,f.applicationPin);
 await assert.rejects(f.create('reversal',f.reversal(p,payPost.result.journalId)),{code:'DISBURSEMENT_SHADOW_DEPENDENCY'});
 // Cross-module: the bill's A/P journal cannot be reversed while a posted application still allocates against it.
 const appJournal:any=(await read(db.pool,f.writer,'report') as any).activity.find((j:any)=>j.id===appPost.result.journalId),billJournalId=appJournal.bills[0].journal.id;assert.ok(billJournalId);const apPolicy:any=await f.getShadow(f.shadowPolicy.id);await sCommand(db.pool,f.writer,'revise',{reason:'Re-pin revised chart'},'ap-policy-revise',f.shadowPolicy.id,apPolicy.revision);await sCommand(db.pool,f.writer,'update',{data:{...f.shadowPolicyData,chartVersionId:f.chartVersionId}},'ap-policy-update',f.shadowPolicy.id,apPolicy.revision+1);const apPa=await f.approveShadow(f.shadowPolicy.id,apPolicy.revision+2,'ap-policy-new');await assert.rejects(f.createShadow('reversal',{...f.entryData,title:'Blocked A/P reversal',policyVersionId:apPa.result.versionId,payableId:null,payableVersionId:null,targetJournalId:billJournalId},'ap-rev-blocked'),{code:'SHADOW_DISBURSEMENT_DEPENDENCY'});
 const rv=(await f.create('reversal',f.reversal(p,appPost.result.journalId))).result.record;await f.approve(rv.id,1,'rv');const rvPost=await f.post(rv.id);const rep:any=await read(db.pool,f.writer,'report');assert.equal(rep.journalCount,3);assert.equal(rep.apMovementDebitCents,'0');assert.equal(rep.unappliedMovementDebitCents,'6000');assert.equal(rep.tieOut.matched,true);
 const orig=rep.activity.find((j:any)=>j.id===appPost.result.journalId),rev=rep.activity.find((j:any)=>j.id===rvPost.result.journalId);assert.deepEqual(rev.rows.map((r:any)=>[r.component,r.debitCents,r.creditCents]),orig.rows.map((r:any)=>[r.component,r.creditCents,r.debitCents]));
 await assert.rejects(f.recordPost(p,f.applicationPin),{code:'DISBURSEMENT_SHADOW_ALREADY_POSTED'});
 await assert.rejects(f.create('reversal',f.reversal(p,appPost.result.journalId)),{code:'DISBURSEMENT_SHADOW_TARGET'});
 const rv2=(await f.create('reversal',f.reversal(p,payPost.result.journalId))).result.record;await f.approve(rv2.id,1,'rv2');await f.post(rv2.id);const final:any=await read(db.pool,f.writer,'report');assert.equal(final.bankMovementCreditCents,'0');assert.equal(final.tieOut.matched,true);assert.equal(final.sourceStatus.filter((s:any)=>s.status==='current_version_unposted').length,2);
 await assert.rejects(f.create('replacement',f.entry(p,f.paymentPin,{targetJournalId:payPost.result.journalId})),{code:'DISBURSEMENT_SHADOW_ALREADY_POSTED'});
 // A corrected, re-accepted payment version is the only valid replacement source.
 const cur:any=await dRead(db.pool,f.writer,'get',{id:f.paymentPin.id});await dCommand(db.pool,f.writer,'revise',{reason:'Annotate'},'pay-rev',cur.id,cur.revision);await dCommand(db.pool,f.writer,'update',{data:{...cur.data,notes:'Corrected note'}},'pay-upd',cur.id,cur.revision+1);await dCommand(db.pool,f.writer,'submit',{reason:'Corrected'},'pay-sub2',cur.id,cur.revision+2);const cur3:any=await dRead(db.pool,f.writer,'get',{id:f.paymentPin.id});const acc=await dCommand(db.pool,f.reviewer,'accept',{reason:'Independent',sha256:cur3.sha256},'pay-acc2',cur3.id,cur3.revision);
 const repl=(await f.create('replacement',f.entry(p,{id:f.paymentPin.id,versionId:acc.result.versionId},{targetJournalId:payPost.result.journalId}))).result.record;await f.approve(repl.id,1,'repl');const rp=await f.post(repl.id);assert.ok(rp.result.journalId);const after:any=await read(db.pool,f.writer,'report');assert.equal(after.bankMovementCreditCents,'6000');assert.equal(after.tieOut.matched,true);await disbursementShadowManifest(db.pool,f.writer);}finally{await db.close();}});

test('pure rule: lines are balanced and typed per source kind',()=>{const policy={bankAccountCode:'B',apAccountCode:'AP',unappliedAccountCode:'U'};
 const pay=disbursementShadowLines({id:'p1',kind:'payment',data:{amountCents:'700'},packet:{vendor:{id:'v'}}},policy);assert.deepEqual(pay.map(r=>[r.component,r.accountCode,r.debitCents,r.creditCents]),[['unapplied','U','700','0'],['bank','B','0','700']]);
 const credit=disbursementShadowLines({id:'a1',kind:'application',data:{fundingKind:'credit',fundingId:'c1',fundingVersionId:'cv',allocations:[{billId:'b1',billVersionId:'bv',amountCents:'300'}]},packet:{vendor:{id:'v'},bills:[{id:'b1',journal:{id:'j1'}}]}},policy);assert.deepEqual(credit.map(r=>[r.component,r.accountCode,r.debitCents,r.creditCents]),[['bill_ap','AP','300','0'],['credit_ap','AP','0','300']]);});

test('coherent restore retains supplier payment journals, a pending request, exact command replay and private history',async()=>{const db=await setupDatabase();try{const f=await fixture(db),p=await f.preparePolicy();await f.recordPost(p,f.paymentPin,'restore-pay');const pending=(await f.create('entry',f.entry(p,f.applicationPin),'restore-pending')).result.record;await command(db.pool,f.writer,'submit',{reason:'Pending survives restore'},'restore-submit',pending.id,1);
 const request:any={kind:'jobs',key:'ds-restore-job',payload:{branchId:f.job.branchId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'DS-REPLAY',name:'Synthetic supplier payment shadow restore replay',state:'draft'}};await createRecord(db.pool,f.ctx,request);
 const result=await verifyRestore({collectionCoverage:{mode:'legacy_not_checked'},context:f.writer,replayContext:f.ctx,request,replaceSyntheticSchema:true});assert.equal(result.disbursementShadowMatch,true);assert.equal(result.disbursementShadowJournals,1);
 const cfg=databaseEnvironment(),url=new URL(cfg.databaseUrl);url.pathname='/roof_phase2a_restore';const restored=new Pool({connectionString:url.toString()});try{const replay=await command(restored,f.writer,'create',{kind:'entry',data:f.entry(p,f.applicationPin)},'restore-pending');assert.equal(replay.replayed,true);assert.equal(replay.result.record.id,pending.id);const m:any=await disbursementShadowManifest(restored,f.writer);assert.equal(m.journals.length,1);assert.equal((await read(restored,f.writer,'report') as any).journalCount,1);}finally{await restored.end();}
 await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.disbursement_shadow_journal SET payload=jsonb_set(payload,'{rows,0,debitCents}','\"1\"')"));await assert.rejects(disbursementShadowManifest(db.pool,f.writer),{code:'DISBURSEMENT_SHADOW_INTEGRITY'});}finally{await db.close();}});
