import type {Pool} from 'pg';
import {bankReviewFixture} from './bank-review-fixture.js';
import {financeCommand} from '../../src/finance/service.js';
import {bankPreparationCommand} from '../../src/bank-preparation/service.js';
import {bankReviewCommand} from '../../src/bank-reviews/service.js';
import {bankAdjustmentCommand as command,bankAdjustmentRead as read} from '../../src/bank-adjustments/service.js';

/** Real retained CSV bytes and reviewed sources, with no synthetic journal insertion. */
export async function bankAdjustmentFixture(db:{pool:Pool;owner:Pool},options:{payment?:boolean;seed?:boolean;historicalReview?:boolean}={}){
 const f=await bankReviewFixture(db,options),historicalSeed=options.historicalReview&&options.seed!==false?await prepareAdjustmentReview({},'adjustment-historical-source'):null,chart=await f.getFinance(f.foundation.chart.id);
 await financeCommand(db.pool,f.writer,'revise',{reason:'Declare typed bank-adjustment offsets'},'adjustment-chart-revise',chart.id,chart.revision);
 await financeCommand(db.pool,f.writer,'update',{data:{...chart.data,accounts:[...chart.data.accounts,
  {code:'6100-BANK-FEES',name:'Declared bank fees',type:'expense',control:'none',active:true,postable:true,parentCode:null},
  {code:'7100-INTEREST',name:'Declared interest income',type:'income',control:'none',active:true,postable:true,parentCode:null},
  {code:'1190-BANK-CLEARING',name:'Declared bank correction clearing',type:'asset',control:'none',active:true,postable:true,parentCode:null}
 ]}},'adjustment-chart-update',chart.id,chart.revision+1);
 const chartVersionId=(await f.acceptFinance(chart.id,chart.revision+2,'adjustment-chart')).result.versionId;
 const bankPolicy=await f.getBank(f.policyPin.id);
 await bankPreparationCommand(db.pool,f.writer,'revise',{reason:'Review current typed bank-adjustment chart'},'adjustment-bank-policy-revise',bankPolicy.id,bankPolicy.revision);
 await bankPreparationCommand(db.pool,f.writer,'update',{data:{...bankPolicy.data,chartVersionId}},'adjustment-bank-policy-update',bankPolicy.id,bankPolicy.revision+1);
 f.policyPin.versionId=(await f.approveBank(bankPolicy.id,bankPolicy.revision+2,'adjustment-bank-policy')).result.versionId;
 const foundation={...f.foundation,chart:{...f.foundation.chart,versionId:chartVersionId}};
 const createAdjustment=(kind:string,data:any,key='bank-adjustment-'+crypto.randomUUID())=>command(db.pool,f.writer,'create',{kind,data},key),getAdjustment=(id:string)=>read(db.pool,f.writer,'get',{id}) as Promise<any>;
 async function approveAdjustment(id:string,revision=1,key=id){
  await command(db.pool,f.writer,'submit',{reason:'Exact proposed-only accounting basis and private evidence ready'},key+'-submit',id,revision);
  const r=await getAdjustment(id);
  return command(db.pool,f.reviewer,'accept',{reason:'Independent controller review of proposed unposted rows; no clearance or posting',sha256:r.sha256},key+'-accept',id,r.revision);
 }
 function adjustmentPolicyData(over:any={}){return {
  title:'Declared bank adjustment treatment authority',documents:f.documents,notes:'Proposals only; QuickBooks remains authoritative',
  bankPolicyId:f.policyPin.id,bankPolicyVersionId:f.policyPin.versionId,profileId:foundation.profile.id,profileVersionId:foundation.profile.versionId,chartId:foundation.chart.id,chartVersionId,periodId:foundation.period.id,periodVersionId:foundation.period.versionId,
  enabled:true,authority:'Controller explicitly authorizes these typed fee, interest and clearing treatments for independent proposed-only review',
  treatments:[
   {code:'FEE',classification:'bank_fee',direction:'withdrawal',offsetAccountCode:'6100-BANK-FEES',declaration:'Explicitly declare withdrawal bank fees to the non-control expense account'},
   {code:'FEE-REFUND',classification:'bank_fee',direction:'deposit',offsetAccountCode:'6100-BANK-FEES',declaration:'Explicitly declare fee refunds to reduce the same non-control bank fee expense'},
   {code:'INTEREST',classification:'interest',direction:'deposit',offsetAccountCode:'7100-INTEREST',declaration:'Explicitly declare bank interest deposits to non-control interest income'},
   {code:'INTEREST-CHARGE',classification:'interest',direction:'withdrawal',offsetAccountCode:'6100-BANK-FEES',declaration:'Explicitly declare interest charges to non-control expense'},
   {code:'CORRECTION-IN',classification:'source_correction',direction:'deposit',offsetAccountCode:'1190-BANK-CLEARING',declaration:'Controller declares this asset clearing offset for a source correction proposal only'},
   {code:'CORRECTION-OUT',classification:'source_correction',direction:'withdrawal',offsetAccountCode:'1190-BANK-CLEARING',declaration:'Controller declares this asset clearing offset for a source correction proposal only'}
  ],...over};}
 const adjustmentPolicy=(await createAdjustment('policy',adjustmentPolicyData(),'adjustment-policy-create')).result.record,policyAcceptance=await approveAdjustment(adjustmentPolicy.id,1,'adjustment-policy'),adjustmentPolicyPin={id:adjustmentPolicy.id,versionId:policyAcceptance.result.versionId};
 function adjustmentData(reviewPin:any,itemKey:string,over:any={}){return {title:'Proposed bank adjustment',documents:f.documents,notes:'Source exceptions remain outstanding and no ledger changes',policyId:adjustmentPolicyPin.id,policyVersionId:adjustmentPolicyPin.versionId,reviewId:reviewPin.id,reviewVersionId:reviewPin.versionId,itemKey,treatmentCode:'FEE',accountingDate:f.day,reference:'ADJUSTMENT-'+crypto.randomUUID().toUpperCase(),reason:'Controller explicitly prepares the declared source classification as proposed-only balanced rows',acknowledgeProposedOnly:true,...over};}
 async function prepareAdjustmentReview(input:{day?:string;rows?:{externalId:string;date?:string;description?:string;amountCents:string;classification?:string}[];bankOpeningCents?:string;bankClosingCents?:string;bookOpeningCents?:string;previousReviewId?:string;previousReviewVersionId?:string;reviewOver?:any}={},key='adjustment-review-'+crypto.randomUUID()){
  const rows=input.rows??[
   {externalId:'ADJ-FEE',amountCents:'-125',classification:'bank_fee'},
   {externalId:'ADJ-INTEREST',amountCents:'250',classification:'interest'},
   {externalId:'ADJ-FEE-REFUND',amountCents:'75',classification:'bank_fee'},
   {externalId:'ADJ-INTEREST-CHARGE',amountCents:'-30',classification:'interest'},
   {externalId:'ADJ-CORRECTION',amountCents:'500',classification:'source_correction'}
  ],bankOpeningCents=input.bankOpeningCents??'10000',bankClosingCents=input.bankClosingCents??(BigInt(bankOpeningCents)+rows.reduce((n,r)=>n+BigInt(r.amountCents),0n)).toString();
  const period=await f.preparePeriod({day:input.day,rows,bankOpeningCents,bankClosingCents,bookOpeningCents:input.bookOpeningCents??'10000'},key);
  const initial=(await f.createReview(f.reviewData(period.reconciliationPin,{...(input.previousReviewId?{previousReviewId:input.previousReviewId,previousReviewVersionId:input.previousReviewVersionId,openingDeclaration:''}:{}),...input.reviewOver}),key+'-create')).result.record;
  const dispositions=initial.packet.calculation.closingOutstanding.map((item:any)=>({itemKey:item.key,classification:rows.find(r=>r.externalId===item.externalId)?.classification??'timing',reason:'Explicit evidence-backed classification for the declared proposed-only treatment',followUpOn:period.day}));
  await bankReviewCommand(db.pool,f.writer,'update',{data:{...initial.data,dispositions}},key+'-classify',initial.id,1);
  const accepted=await f.approveReview(initial.id,2,key),review=await f.getReview(initial.id),reviewPin={id:initial.id,versionId:accepted.result.versionId};
  return {period,review,reviewPin,items:review.packet.calculation.closingOutstanding};
 }
 const seeded=options.seed===false?null:historicalSeed??await prepareAdjustmentReview({},'adjustment-source');
 return {...f,foundation,chartVersionId,adjustmentPolicy:await getAdjustment(adjustmentPolicy.id),adjustmentPolicyPin,adjustmentPolicyData,adjustmentData,createAdjustment,getAdjustment,approveAdjustment,prepareAdjustmentReview,
  ...(seeded?{...seeded,feeItem:seeded.items.find((i:any)=>i.externalId==='ADJ-FEE'),interestItem:seeded.items.find((i:any)=>i.externalId==='ADJ-INTEREST')}: {})};
}
