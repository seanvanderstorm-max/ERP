import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {cashShadowFixture} from './helpers/cash-shadow-fixture.js';
import {receiptScanner} from './helpers/material-receipt-fixture.js';
import {withScope} from '../src/db/scope.js';
import {uploadDocument} from '../src/documents/service.js';
import {cashCommand} from '../src/cash/service.js';
import {cashShadowRead} from '../src/cash-shadow/service.js';
import {bankPreparationCommand as command,bankPreparationRead as read} from '../src/bank-preparation/service.js';
import {bankBookRows} from '../src/bank-preparation/packet.js';
import {bankComparison} from '../src/bank-preparation/calculation.js';
import {bankPreparationManifest} from '../src/bank-preparation/manifest.js';

process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';
process.env.ROOF_CASH_SHADOW_POSTING='synthetic_only';

test('actual customer receipt bank legs preserve exact source, zero-bank exclusions, historical review, pending correction and reversal cutoffs',async t=>{
 const db=await setupDatabase();
 try{
  const f=await cashShadowFixture(db),postingPolicy=await f.prepareShadowPolicy(),receiptPost=await f.recordPost(postingPolicy,f.receiptPin);
  await f.recordPost(postingPolicy,f.applicationPin);await f.recordPost(postingPolicy,f.creditApplicationPin);
  const currentRows=()=>withScope(db.pool,f.writer,c=>bankBookRows(c,'1000-BANK',f.foundation.profile.id,f.day));
  const books=await currentRows();assert.equal(books.length,1);assert.equal(books[0]!.ledger,'cash');assert.equal(books[0]!.journalId,receiptPost.result.journalId);assert.equal(books[0]!.amountCents,'50000');assert.equal(books[0]!.reference,'BANK-RECEIPT-1');assert.equal(books[0]!.eligible,true);assert.equal(books[0]!.sourceStatus,'current');
  const before=await cashShadowRead(db.pool,f.writer,'report');assert.equal((before as any).journalCount,3);
  const get=(id:string)=>read(db.pool,f.writer,'get',{id}) as Promise<any>;
  async function create(kind:string,data:any,key:string){return command(db.pool,f.writer,'create',{kind,data},key);}
  async function approve(id:string,key:string){const draft=await get(id);await command(db.pool,f.writer,'submit',{reason:'Private exact customer bank comparison source ready'},key+'-submit',id,draft.revision);const submitted=await get(id);return command(db.pool,f.reviewer,'accept',{reason:'Independent review of exact customer bank preparation without clearance',sha256:submitted.sha256},key+'-accept',id,submitted.revision);}
  const policyData={title:'Customer receipt bank preparation control',documents:f.documents,notes:'Declared control only; QuickBooks remains authoritative',profileId:f.foundation.profile.id,profileVersionId:f.foundation.profile.versionId,chartId:f.foundation.chart.id,chartVersionId:f.foundation.chart.versionId,accountLabel:'Synthetic customer bank control',bankAccountCode:'1000-BANK',format:'roofus-bank-csv-v1',matchWindowDays:0},policy=(await create('policy',policyData,'bank-cash-policy')).result.record,policyAcceptance=await approve(policy.id,'bank-cash-policy');
  const bytes=Buffer.from('external_id,posted_date,description,amount_cents\nBANK-RECEIPT-1,'+f.day+',Observed customer deposit,50000\n'),file=(await uploadDocument(db.pool,f.writer,{jobId:f.job.id,key:'bank-cash-source',filename:'customer-bank.csv',mediaType:'text/csv',bytes},{scanner:receiptScanner})).result,sourceDocument={jobId:f.job.id,documentId:file.document.id,versionId:file.version.id};
  const imported=(await create('import',{title:'Customer receipt statement source',documents:[...f.documents,sourceDocument],notes:'Exact observed bank CSV',policyId:policy.id,policyVersionId:policyAcceptance.result.versionId,startsOn:f.day,endsOn:f.day,openingCents:'10000',closingCents:'60000',statementReference:'CUSTOMER-BANK-1',sourceDocument},'bank-cash-import')).result.record,importAcceptance=await approve(imported.id,'bank-cash-import');
  const data={title:'Customer receipt exact bank matching preparation',documents:f.documents,notes:'Matching is reviewed preparation only',importId:imported.id,importVersionId:importAcceptance.result.versionId,bookOpeningCents:'10000',matches:[{lineId:imported.packet.lines[0].lineId,ledger:'cash',journalId:receiptPost.result.journalId}],acknowledgeExceptions:false},reconciliation=(await create('reconciliation',data,'bank-cash-reconciliation')).result.record;
  assert.equal(reconciliation.packet.comparison.exceptionCount,0);assert.equal(reconciliation.packet.comparison.totals.bookMovementCents,'50000');assert.equal(reconciliation.packet.comparison.totals.differenceCents,'0');
  await approve(reconciliation.id,'bank-cash-reconciliation');const frozen:any=await read(db.pool,f.writer,'export',{id:reconciliation.id});assert.equal(frozen.preparation.preparationReviewed,true);assert.equal(frozen.bankClearanceVerified,false);assert.deepEqual(await cashShadowRead(db.pool,f.writer,'report'),before);
  await bankPreparationManifest(db.pool,f.writer);

  // A later-posted retrospective receipt and its real linked reversal must not alter
  // the independently captured earlier review, and reversal date controls cutoff arithmetic.
  const priorDay=new Date(Date.parse(f.day+'T00:00:00Z')-86400000).toISOString().slice(0,10);
  if(priorDay.slice(0,7)===f.day.slice(0,7)){
   const retrospective=(await f.createCash('receipt',{...f.receiptData(f.cashPolicy,'RECEIPT-RETROSPECTIVE','7500'),receiptDate:priorDay},'bank-cash-retrospective')).result.record,retrospectiveAcceptance=await f.acceptCash(retrospective.id,1,'bank-cash-retrospective');
   const entry=(await f.createShadow('entry',{...f.shadowEntry(postingPolicy,{id:retrospective.id,versionId:retrospectiveAcceptance.result.versionId}),accountingDate:priorDay},'bank-cash-retrospective-entry')).result.record;await f.approveShadow(entry.id);const retrospectivePost=await f.postShadow(entry.id);
   const reversal=(await f.createShadow('reversal',f.shadowReversal(postingPolicy,retrospectivePost.result.journalId!),'bank-cash-retrospective-reversal')).result.record;await f.approveShadow(reversal.id);await f.postShadow(reversal.id);
   const earlierRows=await withScope(db.pool,f.writer,c=>bankBookRows(c,'1000-BANK',f.foundation.profile.id,priorDay)),earlierReceipt=earlierRows.find(r=>r.journalId===retrospectivePost.result.journalId)!;
   assert.equal(earlierReceipt.reversedAfterCutoff,true);assert.equal(earlierReceipt.reversedAtCutoff,false);assert.equal(earlierReceipt.eligible,true);
   const earlierComparison=bankComparison({startsOn:priorDay,endsOn:priorDay,openingCents:'10000',closingCents:'17500',lines:[],movementCents:'0',duplicateLikeCount:0},earlierRows,[],'10000',0);assert.equal(earlierComparison.totals.bookMovementCents,'7500');assert.equal(earlierComparison.excludedBookRows.length,2);
   const laterRows=await currentRows(),laterReceipt=laterRows.find(r=>r.journalId===retrospectivePost.result.journalId)!;assert.equal(laterReceipt.reversedAtCutoff,true);assert.equal(laterReceipt.eligible,false);assert.equal(laterRows.reduce((n,r)=>n+BigInt(r.amountCents),0n),50000n);
   assert.deepEqual(await read(db.pool,f.writer,'export',{id:reconciliation.id}),frozen);await bankPreparationManifest(db.pool,f.writer);
  }else t.diagnostic('Prior-day reversal scenario requires a prior day in the fixture open month; other cash extraction and historical-source assertions still execute.');

  const source=await f.getCash(f.receiptPin.id);await cashCommand(db.pool,f.writer,'revise',{reason:'Pending receipt evidence correction after captured bank review'},'bank-cash-pending-source',source.id,source.revision);
  const pending=(await currentRows()).find(r=>r.journalId===receiptPost.result.journalId)!;assert.equal(pending.sourceStatus,'pending_correction');assert.equal(pending.eligible,false);
  assert.deepEqual(await read(db.pool,f.writer,'export',{id:reconciliation.id}),frozen);await bankPreparationManifest(db.pool,f.writer);
 }finally{await db.close();}
});
