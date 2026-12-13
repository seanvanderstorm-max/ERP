import {randomUUID} from 'node:crypto';
import {createRecord} from '../../src/commands/receipt.js';
import {uploadDocument} from '../../src/documents/service.js';
import {cashFixture,cashPin,openingData} from './cash-planning-fixture.js';
import {receiptScanner} from './material-receipt-fixture.js';
import type {V} from '../../src/cash-forecasts/model.js';

type CashFixture=Awaited<ReturnType<typeof cashFixture>>;
export async function cashCloseSeed(f:CashFixture,title='Texas weekly cash forecast'){
  const key=randomUUID();
  const create=async(kind:'customers'|'properties'|'jobs',payload:V)=>
    (await createRecord(f.db.pool,f.admin,{kind,key:randomUUID(),payload})).result.record;
  const customer=await create('customers',{displayName:'Weekly cash fixture '+key});
  const property=await create('properties',{customerId:customer.id,addressLine1:'930 Synthetic Way',city:'Austin',stateCode:'TX',postalCode:'78701'});
  const job=await create('jobs',{customerId:customer.id,propertyId:property.id,branchId:f.admin.branchIds[0]!,number:'CF-'+key.slice(0,12),name:'Weekly cash source'});
  const statementDoc=async(filename:string,rows:string[])=>{
    const file=(await uploadDocument(f.db.pool,f.admin,{jobId:job.id,key:randomUUID(),filename,mediaType:'text/csv',
      bytes:Buffer.from(['date,entry,amount_cents',...rows].join('\n')+'\n')},{scanner:receiptScanner})).result;
    return {jobId:job.id,documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256};
  };
  const openingEvidence=await statementDoc('opening-observation.csv',['2026-01-04,closing,100000']);
  const statement=await statementDoc('weekly-observation.csv',['2026-01-05,opening,100000','2026-01-06,receipts,55000',
    '2026-01-08,payments,-37500','2026-01-11,closing,117500']);
  const revisedStatement=await statementDoc('revised-weekly-observation.csv',['2026-01-05,opening,100000','2026-01-06,receipts,55500',
    '2026-01-08,payments,-37500','2026-01-11,closing,118000']);
  const unpaidEvidence=await statementDoc('unpaid-supplier-balance.csv',['2026-01-11,Supplier payment confirmed unpaid,15000']);
  const proposed=await f.saveCash('propose_opening',{...openingData,title,accountReference:'1000-BANK',
    openingCents:'100000',evidenceKind:'private_document',evidence:openingEvidence,reason:'Compared opening cash to the supplied statement.'});
  const active=await f.saveCash('approve_opening',{reason:'Independently verified the original statement.'},proposed,'reviewer');
  const receipt=await f.saveCash('add_manual_cash',{label:'Customer receipt',date:'2026-01-07',direction:'inflow',confidence:'expected',
    amountCents:'60000',reason:'Expected customer payment.'},active);
  const outlay=await f.saveCash('add_manual_cash',{label:'Supplier payment',date:'2026-01-08',direction:'outflow',confidence:'committed',
    amountCents:'40000',reason:'Scheduled supplier disbursement.'},receipt);
  return {job,openingEvidence,statement,revisedStatement,unpaidEvidence,active,receipt,outlay};
}
export async function approveCashSnapshot(f:CashFixture,head:V){
  const prepared=await f.saveCash('prepare_forecast_snapshot',{label:'Approved forecast baseline',reason:'Checked the thirteen projected weeks.'},head);
  const snapshot=await f.saveCash('approve_forecast_snapshot',{snapshot:cashPin(prepared),reason:'Checked the opening and expected cash activity.'},prepared,'reviewer');
  return {prepared,snapshot};
}
