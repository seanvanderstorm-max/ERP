import type {Pool} from 'pg';
import {financeFixture} from './finance-fixture.js';
import {vendorStatementFixture} from './vendor-statement-fixture.js';
import {receiptScanner} from './material-receipt-fixture.js';
import {uploadDocument} from '../../src/documents/service.js';
import {financeCommand} from '../../src/finance/service.js';
import {bankPreparationCommand as command,bankPreparationRead as read} from '../../src/bank-preparation/service.js';

/** Real accepted policies/evidence; optional full AP/payment journals, never direct synthetic journal insertion. */
export async function bankPreparationFixture(db:{pool:Pool;owner:Pool},options:{payment?:boolean}={}){
 const f:any=options.payment?await vendorStatementFixture(db):await financeFixture(db),foundation=options.payment?f.foundation:await f.prepareFoundation();
 let chartVersionId=options.payment?f.chartVersionId:foundation.chart.versionId;
 if(!options.payment){
  const chart=await f.getFinance(foundation.chart.id);
  await financeCommand(db.pool,f.writer,'revise',{reason:'Declare a synthetic bank control for preparation tests'},'bank-chart-revise',chart.id,chart.revision);
  await financeCommand(db.pool,f.writer,'update',{data:{...chart.data,accounts:[...chart.data.accounts,{code:'1000-BANK',name:'Synthetic bank control',type:'asset',control:'bank',active:true,postable:true,parentCode:null}]}},'bank-chart-update',chart.id,chart.revision+1);
  chartVersionId=(await f.acceptFinance(chart.id,chart.revision+2,'bank-chart')).result.versionId;
 }
 const day=options.payment?f.day:f.sourceData.accountingDate,createBank=(kind:string,data:any,key='bank-'+crypto.randomUUID())=>command(db.pool,f.writer,'create',{kind,data},key),getBank=(id:string)=>read(db.pool,f.writer,'get',{id}) as Promise<any>;
 async function approveBank(id:string,revision=1,key=id){await command(db.pool,f.writer,'submit',{reason:'Private bank preparation evidence and exact basis ready'},key+'-submit',id,revision);const r=await getBank(id);return command(db.pool,f.reviewer,'accept',{reason:'Independent exact bank preparation review; no clearance or posting',sha256:r.sha256},key+'-accept',id,r.revision);}
 const policyData={title:'Synthetic bank CSV declaration',documents:f.documents,notes:'QuickBooks is authoritative; account mapping is declared only',profileId:foundation.profile.id,profileVersionId:foundation.profile.versionId,chartId:foundation.chart.id,chartVersionId,accountLabel:'Synthetic operating account',bankAccountCode:'1000-BANK',format:'roofus-bank-csv-v1',matchWindowDays:3};
 const policy=(await createBank('policy',policyData,'bank-policy-create')).result.record,policyAcceptance=await approveBank(policy.id,1,'bank-policy'),policyPin={id:policy.id,versionId:policyAcceptance.result.versionId};
 async function csv(rows:{externalId:string;date?:string;description?:string;amountCents:string}[],key='bank-csv-'+crypto.randomUUID()){
  const quote=(s:string)=>/[",\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;
  const bytes=Buffer.from('external_id,posted_date,description,amount_cents\n'+rows.map(r=>[r.externalId,r.date??day,r.description??'Synthetic bank observation',r.amountCents].map(quote).join(',')).join('\n')+'\n');
  const file=(await uploadDocument(db.pool,f.writer,{jobId:f.job.id,key,filename:'synthetic-bank.csv',mediaType:'text/csv',bytes},{scanner:receiptScanner})).result;
  return {bytes,file,ref:{jobId:f.job.id,documentId:file.document.id,versionId:file.version.id}};
 }
 function importData(source:any,over:any={}){return {title:'Synthetic bank statement import',documents:[source.ref],notes:'Private parsed bank evidence; no transaction created',policyId:policyPin.id,policyVersionId:policyPin.versionId,startsOn:day,endsOn:day,openingCents:'10000',closingCents:options.payment?'4000':'10250',statementReference:'SYNTHETIC-BANK-1',sourceDocument:source.ref,...over};}
 function reconciliationData(importPin:any,over:any={}){return {title:'Synthetic bank reconciliation preparation',documents:f.documents,notes:'Comparison only; no entry cleared',importId:importPin.id,importVersionId:importPin.versionId,bookOpeningCents:'10000',matches:[],acknowledgeExceptions:true,...over};}
 return {...f,day,foundation,chartVersionId,policyData,policyPin,createBank,getBank,approveBank,csv,importData,reconciliationData};
}
