import type {Pool} from 'pg';
import {disbursementFixture} from './disbursement-fixture.js';
import {additionalPayableReadiness} from './payable-fixture.js';
import {disbursementShadowCommand as shadowCommand,disbursementShadowRead as shadowRead} from '../../src/disbursement-shadow/service.js';
import {shadowCommand as apCommand} from '../../src/shadow/service.js';
import {vendorStatementCommand as statementCommand,vendorStatementRead as statementRead} from '../../src/vendor-statements/service.js';
import {openingCommand,openingRead} from '../../src/openings/service.js';
import {payableCommand} from '../../src/payables/service.js';

export const shiftDay=(day:string,days:number)=>new Date(Date.parse(day+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);

/** Full real preparation/posting chain: AP bill 5,450; observed payment 6,000; payment application 5,000. */
export async function vendorStatementFixture(db:{pool:Pool;owner:Pool},options:{postPayment?:boolean;postApplication?:boolean}={}){
 const f=await disbursementFixture(db),preparationPolicy=await f.policy();
 const payment=(await f.create('payment',f.paymentData(preparationPolicy))).result.record,pa=await f.approve(payment.id),paymentPin={id:payment.id,versionId:pa.result.versionId};
 const application=(await f.create('application',f.applicationData(preparationPolicy,paymentPin,[{...f.billPin,amountCents:'5000'}]))).result.record,aa=await f.approve(application.id),applicationPin={id:application.id,versionId:aa.result.versionId};
 const fd=f.foundation,postingPolicyData={title:'Synthetic supplier payment posting policy',documents:f.documents,profileId:fd.profile.id,profileVersionId:fd.profile.versionId,chartId:fd.chart.id,chartVersionId:f.chartVersionId,periodId:fd.period.id,periodVersionId:fd.period.versionId,purpose:'synthetic_supplier_payment',enabled:true,authority:'Independent synthetic controller: bank/unapplied/AP test journals only; no money moves',bankAccountCode:'1000-BANK',apAccountCode:'2000-AP',unappliedAccountCode:'1300-UNAPPLIED-PAY',paymentTreatment:'bank_to_unapplied',applicationTreatment:'unapplied_to_ap_and_credit_transfer'};
 const createPosting=(kind:string,data:any,key='vs-posting-'+crypto.randomUUID())=>shadowCommand(db.pool,f.writer,'create',{kind,data},key),getPosting=(id:string)=>shadowRead(db.pool,f.writer,'get',{id}) as Promise<any>;
 async function approvePosting(id:string,revision=1,key=id){await shadowCommand(db.pool,f.writer,'submit',{reason:'Exact synthetic posting evidence ready'},key+'-submit',id,revision);const r=await getPosting(id);return shadowCommand(db.pool,f.reviewer,'accept',{reason:'Independent supplier payment ledger review',sha256:r.sha256},key+'-accept',id,r.revision);}
 async function postPosting(id:string,key='vs-post-'+id){const r=await getPosting(id);return shadowCommand(db.pool,f.writer,'post',{reason:'Explicit synthetic posting for statement test',sha256:r.sha256},key,id,r.revision);}
 const policyRecord=(await createPosting('policy',postingPolicyData,'vs-posting-policy')).result.record,policyAcceptance=await approvePosting(policyRecord.id),postingPolicy={id:policyRecord.id,versionId:policyAcceptance.result.versionId};
 const postingEntry=(source:any,over:any={})=>({title:'Exact synthetic payment statement source',documents:f.documents,policyId:postingPolicy.id,policyVersionId:postingPolicy.versionId,disbursementId:source.id,disbursementVersionId:source.versionId,targetJournalId:null,accountingDate:f.day,...over});
 const postingReversal=(targetJournalId:string)=>postingEntry({id:null,versionId:null},{title:'Linked statement test reversal',targetJournalId});
 async function recordPost(source:any,key='vs-source-'+crypto.randomUUID()){const r=(await createPosting('entry',postingEntry(source),key)).result.record;await approvePosting(r.id,1,key);return postPosting(r.id,key+'-post');}
 const paymentPost=options.postPayment===false?null:await recordPost(paymentPin,'vs-payment');
 const applicationPost=options.postApplication===false||!paymentPost?null:await recordPost(applicationPin,'vs-application');
 const statementData=(cutoff=f.day,over:any={})=>({title:'Synthetic supplier statement',vendorId:f.vendor.id,cutoff,notes:'Private test statement; QuickBooks remains authoritative',documents:f.documents,...over});
 const createStatement=(data:any=statementData(),key='vs-statement-'+crypto.randomUUID(),kind='statement')=>statementCommand(db.pool,f.writer,'create',{kind,data},key),getStatement=(id:string)=>statementRead(db.pool,f.writer,'get',{id}) as Promise<any>;
 async function approveStatement(id:string,revision=1,key=id){await statementCommand(db.pool,f.writer,'submit',{reason:'Frozen supplier activity ready'},key+'-submit',id,revision);const r=await getStatement(id);return statementCommand(db.pool,f.reviewer,'accept',{reason:'Independent exact supplier balance and source review',sha256:r.sha256},key+'-accept',id,r.revision);}
 const openingData=(over:any={})=>({title:'Supplier opening from synthetic QuickBooks evidence',asOf:shiftDay(f.day,-1),controlCents:'9000',notes:'Declaration only',lines:[{vendorId:f.vendor.id,kind:'bill_open',cents:'10000',reference:'QB-OPEN-BILL'},{vendorId:f.vendor.id,kind:'vendor_credit',cents:'1000',reference:'QB-OPEN-CREDIT'},{vendorId:f.vendor.id,kind:'vendor_prepayment',cents:'500',reference:'QB-OPEN-PREPAYMENT'}],documents:f.documents,...over});
 const createOpening=(data:any=openingData(),key='vs-opening-'+crypto.randomUUID())=>openingCommand(db.pool,f.writer,'create',{kind:'supplier_opening',data},key),getOpening=(id:string)=>openingRead(db.pool,f.writer,'get',{id}) as Promise<any>;
 async function approveOpening(id:string,revision=1,key=id){await openingCommand(db.pool,f.writer,'submit',{reason:'Explicit supplier opening evidence ready'},key+'-submit',id,revision);const r=await getOpening(id);return openingCommand(db.pool,f.reviewer,'accept',{reason:'Independent exact supplier opening declaration review',sha256:r.sha256},key+'-accept',id,r.revision);}
 async function postVendorCredit(){
  // The 6A fixture added bank accounts after the initial bill. Credit preparation must use the newly accepted chart throughout.
  const foundation={...fd,chart:{...fd.chart,versionId:f.chartVersionId}},creditBasis=await additionalPayableReadiness({...f,foundation},db,true);
  const tax=await f.getPayable(f.bill.packet.taxPolicy.id);
  await payableCommand(db.pool,f.writer,'revise',{reason:'Refresh declared tax treatment to the current chart'},'vs-credit-tax-revise',tax.id,tax.revision);
  await payableCommand(db.pool,f.writer,'update',{data:{...tax.data,title:'Credit tax treatment on current chart',chartVersionId:f.chartVersionId}},'vs-credit-tax-update',tax.id,tax.revision+1);
  const taxAcceptance=await f.acceptPayable(tax.id,tax.revision+2,'vs-credit-tax');
  const credit=(await f.createPayable('credit',{...f.payableData({id:tax.id,versionId:taxAcceptance.result.versionId}),title:'Supplier credit for statement test',sourceId:creditBasis.source.id,sourceVersionId:creditBasis.source.versionId,allocationIds:[creditBasis.allocation.id],readiness:[{readinessId:creditBasis.readiness.id,readinessVersionId:creditBasis.readiness.versionId}],dueDate:null},'vs-credit-payable')).result.record,creditAcceptance=await f.acceptPayable(credit.id,1,'vs-credit-payable');
  const current=await f.getShadow(f.shadowPolicy.id);
  await apCommand(db.pool,f.writer,'revise',{reason:'Refresh AP posting policy to the current chart'},'vs-ap-policy-revise',current.id,current.revision);
  await apCommand(db.pool,f.writer,'update',{data:{...f.shadowPolicyData,chartVersionId:f.chartVersionId}},'vs-ap-policy-update',current.id,current.revision+1);
  const apPolicyAcceptance=await f.approveShadow(current.id,current.revision+2,'vs-ap-policy');
  const entry=(await f.createShadow('entry',{...f.entryData,title:'Synthetic supplier credit recognition',policyVersionId:apPolicyAcceptance.result.versionId,payableId:credit.id,payableVersionId:creditAcceptance.result.versionId},'vs-credit-ap-entry')).result.record;
  await f.approveShadow(entry.id,1,'vs-credit-ap-entry');const apPost=await f.postShadow(entry.id,'vs-credit-ap-post');
  return {id:credit.id,versionId:creditAcceptance.result.versionId,journalId:apPost.result.journalId};
 }
 async function postCreditApplication(credit:any,amountCents='300'){
  const r=(await f.create('application',f.applicationData(preparationPolicy,credit,[{...f.billPin,amountCents}],{title:'Vendor credit allocation for statement test',fundingKind:'credit'}),'vs-credit-application')).result.record,a=await f.approve(r.id);
  const pin={id:r.id,versionId:a.result.versionId},post=await recordPost(pin,'vs-credit-application-post');return {pin,post};
 }
 return {...f,preparationPolicy,paymentPin,applicationPin,postingPolicy,postingPolicyData,paymentPost,applicationPost,createPosting,getPosting,approvePosting,postPosting,postingEntry,postingReversal,recordPost,statementData,createStatement,getStatement,approveStatement,openingData,createOpening,getOpening,approveOpening,postVendorCredit,postCreditApplication};
}
