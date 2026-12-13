import type {Pool} from 'pg';
import {bankPreparationFixture} from './bank-preparation-fixture.js';
import {bankReviewCommand as command,bankReviewRead as read} from '../../src/bank-reviews/service.js';

/** Real foundation, private statement bytes and independent preparation reviews. */
export async function bankReviewFixture(db:{pool:Pool;owner:Pool},options:{payment?:boolean}={}){
 const f=await bankPreparationFixture(db,options);
 const createReview=(data:any,key='bank-review-'+crypto.randomUUID())=>command(db.pool,f.writer,'create',{kind:'review',data},key),getReview=(id:string)=>read(db.pool,f.writer,'get',{id}) as Promise<any>;
 async function approveReview(id:string,revision=1,key=id){
  await command(db.pool,f.writer,'submit',{reason:'Exact bank exceptions, classifications and carried items prepared'},key+'-submit',id,revision);
  const r=await getReview(id);
  return command(db.pool,f.reviewer,'accept',{reason:'Independent evidence and exact outstanding-item review; no clearance or posting',sha256:r.sha256},key+'-accept',id,r.revision);
 }
 function reviewData(reconciliationPin:any,over:any={}){
  return {title:'Synthetic bank exception review',documents:f.documents,notes:'Follow-up and comparison only; QuickBooks remains authoritative',reconciliationId:reconciliationPin.id,reconciliationVersionId:reconciliationPin.versionId,previousReviewId:null,previousReviewVersionId:null,openingBookItems:[],openingDeclaration:'Controller explicitly declares the initial outstanding-item opening from private evidence; balances remain unverified',matches:[],reversalPairs:[],dispositions:[],acknowledgeExceptions:true,...over};
 }
 async function preparePeriod(input:{day?:string;rows:{externalId:string;date?:string;description?:string;amountCents:string}[];bankOpeningCents:string;bankClosingCents:string;bookOpeningCents:string;matches?:{externalId:string;ledger:'cash'|'payment';journalId:string}[]},key='bank-review-period-'+crypto.randomUUID()){
  const day=input.day??f.day,source=await f.csv(input.rows.map(r=>({...r,date:r.date??day})),key+'-csv');
  const imported=(await f.createBank('import',f.importData(source,{title:'Synthetic statement '+key,startsOn:day,endsOn:day,openingCents:input.bankOpeningCents,closingCents:input.bankClosingCents,statementReference:key}),key+'-import')).result.record;
  const ia=await f.approveBank(imported.id,1,key+'-import'),importPin={id:imported.id,versionId:ia.result.versionId};
  const matches=(input.matches??[]).map(m=>{const l=imported.packet.lines.find((l:any)=>l.externalId===m.externalId);if(!l)throw Error('Fixture match line not found');return {lineId:l.lineId,ledger:m.ledger,journalId:m.journalId};});
  const reconciliation=(await f.createBank('reconciliation',f.reconciliationData(importPin,{title:'Synthetic comparison '+key,bookOpeningCents:input.bookOpeningCents,matches}),key+'-reconciliation')).result.record;
  const ra=await f.approveBank(reconciliation.id,1,key+'-reconciliation'),reconciliationPin={id:reconciliation.id,versionId:ra.result.versionId};
  return {day,source,imported,importPin,reconciliation,reconciliationPin};
 }
 const dispositionsFor=(record:any,followUpOn:string,classification='timing')=>record.packet.calculation.closingOutstanding.map((item:any)=>({itemKey:item.itemKey??item.key,classification,reason:'Explicit evidence-backed follow-up; no item is resolved or posted',followUpOn}));
 return {...f,createReview,getReview,approveReview,reviewData,preparePeriod,dispositionsFor};
}
