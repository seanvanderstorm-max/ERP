import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {authenticateTest,tenantBId,entityBId,branchBId} from './helpers/principals.js';
import {bankPreparationFixture} from './helpers/bank-preparation-fixture.js';
import {createApp} from '../src/http/app.js';
import {createRecord} from '../src/commands/receipt.js';
import {verifyRestore} from '../scripts/verify-restore.js';
import {withScope} from '../src/db/scope.js';
import {bankPreparationCommand as command,bankPreparationRead as read} from '../src/bank-preparation/service.js';
import {bankPreparationManifest} from '../src/bank-preparation/manifest.js';
import {disbursementCommand} from '../src/disbursements/service.js';
import {disbursementShadowRead} from '../src/disbursement-shadow/service.js';
import {uploadDocument} from '../src/documents/service.js';
import {receiptScanner} from './helpers/material-receipt-fixture.js';
import {databaseEnvironment} from '../src/config.js';

process.env.ROOF_SHADOW_POSTING='synthetic_only';
process.env.ROOF_DISBURSEMENT_SHADOW_POSTING='synthetic_only';

test('bank preparation routes require authentication before any database access',async()=>{
 const pool=new Pool(),app=createApp({pool,authenticate:authenticateTest});
 try{for(const path of ['/v1/bank-preparation','/v1/bank-preparation/sources','/v1/bank-preparation/10000000-0000-4000-8000-000000000099/export'])assert.equal((await app.inject(path)).statusCode,401);}finally{await app.close();await pool.end();}
});

test('bank preparation independently reviews actual private CSV, serializes duplicate commands, enforces current scope and recovers frozen evidence',async()=>{
 const db=await setupDatabase();try{
  const f=await bankPreparationFixture(db),source=await f.csv([{externalId:'BANK-250',amountCents:'250'}]),data=f.importData(source),first=await f.createBank('import',data,'bank-import-once'),r=first.result.record;
  assert.equal(r.packet.sourceSha256,source.file.version.sha256);assert.equal(r.packet.movementCents,'250');assert.equal(r.packet.lines.length,1);assert.equal(r.packet.lines[0].amountCents,'250');assert.equal(r.packet.bankControlDifferenceCents,'0');
  const replay=await f.createBank('import',data,'bank-import-once');assert.equal(replay.replayed,true);assert.equal(replay.result.versionId,first.result.versionId);
  await assert.rejects(f.createBank('import',{...data,title:'Different input'},'bank-import-once'),{code:'IDEMPOTENCY_CONFLICT'});
  await assert.rejects(read(db.pool,f.writer,'export',{id:r.id}),{code:'BANK_PREPARATION_NOT_ACCEPTED'});
  await command(db.pool,f.writer,'submit',{reason:'Private parsed source ready'},'bank-submit',r.id,1);let current=await f.getBank(r.id);
  await assert.rejects(command(db.pool,f.writer,'accept',{reason:'Self approval refused',sha256:current.sha256},'bank-self',r.id,2),{code:'SEPARATE_REVIEWER_REQUIRED'});
  await assert.rejects(command(db.pool,f.reviewer,'accept',{reason:'Wrong exact hash',sha256:'0'.repeat(64)},'bank-hash',r.id,2),{code:'PREVIEW_CONFLICT'});
  const accept={reason:'Independently reviewed exact private bank import',sha256:current.sha256},approved=await command(db.pool,f.reviewer,'accept',accept,'bank-accept-once',r.id,2),acceptReplay=await command(db.pool,f.reviewer,'accept',accept,'bank-accept-once',r.id,2);
  assert.equal(acceptReplay.replayed,true);assert.equal(approved.result.versionId,acceptReplay.result.versionId);
  const importPin={id:r.id,versionId:approved.result.versionId};
  const rd=f.reconciliationData(importPin,{acknowledgeExceptions:false}),recon=(await f.createBank('reconciliation',rd,'bank-recon')).result.record;
  assert.equal(recon.packet.comparison.totals.bankClosingCents,'10250');assert.equal(recon.packet.comparison.totals.bookClosingCents,'10000');assert.equal(recon.packet.comparison.totals.differenceCents,'250');assert.equal(recon.packet.comparison.unmatchedBankLines.length,1);
  await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Exceptions not acknowledged'},'bank-no-exceptions',recon.id,1),{code:'BANK_PREPARATION_EXCEPTIONS'});
  const concurrent=await Promise.allSettled([command(db.pool,f.writer,'update',{data:{...rd,acknowledgeExceptions:true}},'bank-recon-update-a',recon.id,1),command(db.pool,f.writer,'update',{data:{...rd,title:'Conflicting draft update',acknowledgeExceptions:true}},'bank-recon-update-b',recon.id,1)]);
  assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);assert.equal((concurrent.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.code,'REVISION_CONFLICT');
  current=await f.getBank(recon.id);await f.approveBank(current.id,current.revision,'bank-recon-review');
  const exported:any=await read(db.pool,f.writer,'export',{id:recon.id});assert.equal(exported.preparation.preparationReviewed,true);assert.equal(exported.externallyReconciled,false);assert.equal(exported.bankClearanceVerified,false);assert.equal(exported.productionPosting,false);assert.equal(exported.preparation.comparison.totals.differenceCents,'250');
  const sources:any=await read(db.pool,f.writer,'sources');assert.equal(sources.records.find((x:any)=>x.id===r.id).effectiveVersionId,approved.result.versionId);assert.equal(sources.finance.find((x:any)=>x.id===f.foundation.profile.id).effectiveVersionId,f.foundation.profile.versionId);
  await assert.rejects(command(db.pool,f.writer,'update',{data},'bank-edit-accepted',r.id,3),{code:'BANK_PREPARATION_FROZEN'});
  await assert.rejects(withScope(db.pool,f.writer,c=>c.query("UPDATE roof_ops.bank_preparation_version SET reason='runtime mutation' WHERE record_id=$1",[r.id])),{code:'42501'});
  assert.equal((await withScope(db.pool,{...f.writer,tenantId:tenantBId,entityId:entityBId,branchIds:[branchBId]},c=>c.query('SELECT * FROM roof_ops.bank_preparation_record'))).rowCount,0);
  await assert.rejects(read(db.pool,{...f.writer,branchIds:[]},'list'),{code:'FINANCE_ENTITY_SCOPE'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'bank-preparation:export') WHERE id=$1",[f.writer.subject]);await assert.rejects(read(db.pool,f.writer,'export',{id:recon.id}),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(array_remove(grants,'cash-shadow:read'),'bank-preparation:export') WHERE id=$1",[f.writer.subject]);await assert.rejects(read(db.pool,f.writer,'sources'),{code:'FORBIDDEN'});await assert.rejects(f.createBank('import',data,'bank-import-once'),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'cash-shadow:read') WHERE id=$1",[f.writer.subject]);
  // A retired historical evidence branch must remain protected even after full scope over the remaining active branches.
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[f.job.branchId]));
  await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=array_remove(branch_ids,$2::uuid) WHERE id=$1',[f.writer.subject,f.job.branchId]);
  try{
   for(const kind of ['list','sources','get','versions','export'] as const)await assert.rejects(read(db.pool,f.writer,kind,{id:recon.id}),{code:'FORBIDDEN'});
   await assert.rejects(f.createBank('import',data,'bank-import-once'),{code:'FORBIDDEN'});
   await assert.rejects(command(db.pool,f.writer,'revise',{reason:'Denied retired evidence branch'},'bank-retired-branch-revise',recon.id,exported.record.revision),{code:'FORBIDDEN'});
  }finally{
   await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[f.job.branchId]));
   await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[f.writer.subject,[...f.writer.branchIds]]);
  }
  // Atomic immutable-history failure must not consume the key or leave a partially changed draft.
  const oldPolicy=await f.getBank(f.policyPin.id);await command(db.pool,f.writer,'revise',{reason:'Refresh declared bank mapping after frozen review'},'bank-pending-policy',oldPolicy.id,oldPolicy.revision);
  const pending=await f.getBank(oldPolicy.id),before=await bankPreparationManifest(db.pool,f.writer);
  await db.owner.query("CREATE FUNCTION roof_ops.reject_bank_preparation_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic bank history failure'; END $$");await db.owner.query('CREATE TRIGGER reject_bank_preparation_history BEFORE INSERT ON roof_ops.bank_preparation_version FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_bank_preparation_history()');
  try{await assert.rejects(command(db.pool,f.writer,'update',{data:{...pending.data,title:'Atomic changed title'}},'bank-atomic-retry',pending.id,pending.revision),{code:'SERVICE_UNAVAILABLE'});assert.deepEqual(await bankPreparationManifest(db.pool,f.writer),before);}finally{await db.owner.query('DROP TRIGGER reject_bank_preparation_history ON roof_ops.bank_preparation_version');await db.owner.query('DROP FUNCTION roof_ops.reject_bank_preparation_history()');}
  const atomic=await command(db.pool,f.writer,'update',{data:{...pending.data,title:'Atomic changed title'}},'bank-atomic-retry',pending.id,pending.revision);assert.equal(atomic.replayed,false);assert.equal(atomic.result.record.revision,pending.revision+1);
  const noop=await command(db.pool,f.reviewer,'update',{data:atomic.result.record.data},'bank-noop-preparer',pending.id,atomic.result.record.revision);assert.equal(noop.result.record.preparedBy,f.writer.subject);
  // Coherent scratch restoration must recover accepted, pending and replayable bank records and actual bytes.
  const request:any={kind:'jobs',key:'bank-restore-job',payload:{branchId:f.job.branchId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'BANK-REPLAY',name:'Synthetic bank recovery replay',state:'draft'}};await createRecord(db.pool,f.ctx,request);
  const restore:any=await verifyRestore({collectionCoverage:{mode:'legacy_not_checked'},context:f.writer,replayContext:f.ctx,request,replaceSyntheticSchema:true});assert.equal(restore.bankPreparationMatch,true);assert.equal(restore.bankPreparationRecords,3);assert.equal(restore.documentsMatch,true);
  const saved=await bankPreparationManifest(db.pool,f.writer);
  await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.document_content SET bytes=decode('74616d7065726564','hex') WHERE id=(SELECT object_id FROM roof_ops.document_version WHERE id=$1)",[source.ref.versionId]));
  await assert.rejects(bankPreparationManifest(db.pool,f.writer),(e:any)=>typeof e.code==='string'&&e.code.endsWith('_INTEGRITY'));
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.document_content SET bytes=$2 WHERE id=(SELECT object_id FROM roof_ops.document_version WHERE id=$1)',[source.ref.versionId,source.bytes]));assert.deepEqual(await bankPreparationManifest(db.pool,f.writer),saved);
 }finally{await db.close();}
});

test('bank imports reserve actual source bytes, external IDs and statement ranges, and stale declarations require a refreshed draft',async()=>{
 const db=await setupDatabase(),parallel=new Pool({connectionString:databaseEnvironment().databaseUrl,max:2});try{
  const f=await bankPreparationFixture(db),source=await f.csv([{externalId:'BANK-UNIQUE',amountCents:'250'}]),data=f.importData(source);
  const concurrent=await Promise.allSettled([command(parallel,f.writer,'create',{kind:'import',data},'bank-duplicate-a'),command(parallel,f.reviewer,'create',{kind:'import',data},'bank-duplicate-b')]);assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);const duplicate=(concurrent.find(x=>x.status==='rejected') as PromiseRejectedResult).reason;assert.ok(['BANK_PREPARATION_DUPLICATE','BANK_PREPARATION_OVERLAP'].includes(duplicate.code));
  const first=(concurrent.find(x=>x.status==='fulfilled') as PromiseFulfilledResult<any>).value.result.record;
  const other=await f.csv([{externalId:'BANK-DISTINCT',amountCents:'250'}]);await assert.rejects(f.createBank('import',f.importData(other),'bank-overlap'),{code:'BANK_PREPARATION_OVERLAP'});
  const priorDay=new Date(Date.parse(f.day+'T00:00:00Z')-86400000).toISOString().slice(0,10),reused=await f.csv([{externalId:'BANK-UNIQUE',date:priorDay,amountCents:'250'}]);await assert.rejects(f.createBank('import',f.importData(reused,{startsOn:priorDay,endsOn:priorDay}),'bank-external-id-reuse'),{code:'BANK_PREPARATION_DUPLICATE'});
  await assert.rejects(command(db.pool,f.writer,'update',{data:{...data,startsOn:'2026-01-01'}},'bank-identity',first.id,1),{code:'BANK_PREPARATION_IDENTITY'});
  // Explicit void frees an unaccepted range; a correction uses the same retained identity.
  await command(db.pool,f.writer,'void',{reason:'Withdraw this unaccepted source import'},'bank-void',first.id,1);
  const replacement=(await f.createBank('import',f.importData(other),'bank-after-void')).result.record;
  // Updating evidence after the basis was prepared prevents submission of the stale import.
  await uploadDocument(db.pool,f.writer,{jobId:f.job.id,documentId:other.file.document.id,expectedRevision:1,key:'bank-csv-new-version',filename:'synthetic-bank.csv',mediaType:'text/csv',bytes:Buffer.from(other.bytes.toString().replace('BANK-DISTINCT','BANK-CORRECTED'))},{scanner:receiptScanner});
  await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Try stale CSV evidence'},'bank-stale-csv',replacement.id,1),{code:'PACKING_EVIDENCE_NOT_READY'});
  const bad=await f.csv([{externalId:'BANK-BAD-CONTROL',amountCents:'250'}]),badData=f.importData(bad,{closingCents:'10249'});
  await command(db.pool,f.writer,'void',{reason:'Withdraw superseded unaccepted import'},'bank-void-replacement',replacement.id,1);
  const badImport=(await f.createBank('import',badData,'bank-control')).result.record;assert.equal(badImport.packet.bankControlDifferenceCents,'1');await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Off by one declared balance'},'bank-control-submit',badImport.id,1),{code:'BANK_PREPARATION_CONTROL'});
  await command(db.pool,f.writer,'void',{reason:'Withdraw unaccepted incorrect declared balance'},'bank-control-void',badImport.id,1);
  const quarantinedBytes=Buffer.from('external_id,posted_date,description,amount_cents\nBANK-QUARANTINE,'+f.day+',Unscanned bank evidence,250\n'),unscanned=(await uploadDocument(db.pool,f.writer,{jobId:f.job.id,key:'bank-unscanned-source',filename:'unscanned-bank.csv',mediaType:'text/csv',bytes:quarantinedBytes})).result;
  assert.equal(unscanned.version.scanState,'quarantined');
  const unscannedSource={ref:{jobId:f.job.id,documentId:unscanned.document.id,versionId:unscanned.version.id}},unscannedData=f.importData(unscannedSource),unscannedImport=(await f.createBank('import',unscannedData,'bank-unscanned-import')).result.record;
  await assert.rejects(command(db.pool,f.writer,'submit',{reason:'CSV parsing does not bypass quarantine'},'bank-unscanned-submit',unscannedImport.id,1),{code:'PACKING_EVIDENCE_NOT_READY'});
  const policy=await f.getBank(f.policyPin.id);await command(db.pool,f.writer,'revise',{reason:'Review pending account mapping correction'},'bank-policy-reopen',policy.id,policy.revision);
  await assert.rejects(command(db.pool,f.writer,'update',{data:unscannedData},'bank-pending-policy-source',unscannedImport.id,1),(e:any)=>['BANK_PREPARATION_SOURCE','BANK_PREPARATION_SOURCE_CHANGED'].includes(e.code));
 }finally{await parallel.end();await db.close();}
});

test('real supplier bank journal matches once, excludes zero-bank applications, freezes exports and rejects later changed source review',async()=>{
 const db=await setupDatabase();try{
  const f=await bankPreparationFixture(db,{payment:true}),before=await disbursementShadowRead(db.pool,f.writer,'report'),source=await f.csv([{externalId:'SUPPLIER-6000',amountCents:'-6000'}]),data=f.importData(source),i=(await f.createBank('import',data,'bank-payment-import')).result.record,ia=await f.approveBank(i.id,1,'bank-payment-import'),pin={id:i.id,versionId:ia.result.versionId};
  const empty=(await f.createBank('reconciliation',f.reconciliationData(pin),'bank-payment-recon')).result.record,comparison=empty.packet.comparison;
  assert.equal(comparison.periodBookRows.length,1);assert.equal(comparison.periodBookRows[0].journalId,f.paymentPost.result.journalId);assert.equal(comparison.periodBookRows[0].amountCents,'-6000');assert.equal(comparison.totals.differenceCents,'0');assert.equal(comparison.suggestions[0].candidates.length,1);assert.equal(comparison.matches.length,0);
  const matches=[{lineId:i.packet.lines[0].lineId,ledger:'payment',journalId:f.paymentPost.result.journalId}],matched=f.reconciliationData(pin,{matches,acknowledgeExceptions:false});
  await command(db.pool,f.writer,'update',{data:matched},'bank-payment-match',empty.id,1);await f.approveBank(empty.id,2,'bank-payment-match');
  const exported:any=await read(db.pool,f.writer,'export',{id:empty.id});assert.equal(exported.preparation.comparison.matches.length,1);assert.equal(exported.preparation.comparison.exceptionCount,0);assert.equal(exported.bankClearanceVerified,false);assert.deepEqual(await disbursementShadowRead(db.pool,f.writer,'report'),before);
  await assert.rejects(f.createBank('reconciliation',matched,'bank-duplicate-recon'),(e:any)=>['BANK_PREPARATION_DUPLICATE','BANK_PREPARATION_MATCH_RESERVED'].includes(e.code));
  // A pending correction must not rewrite the historical accepted export.
  const payment=await f.get(f.paymentPin.id);await disbursementCommand(db.pool,f.writer,'revise',{reason:'Pending source correction after bank review'},'bank-payment-source-revise',payment.id,payment.revision);
  assert.deepEqual(await read(db.pool,f.writer,'export',{id:empty.id}),exported);
  const current=await f.getBank(empty.id);await command(db.pool,f.writer,'revise',{reason:'Refresh bank preparation after source correction'},'bank-payment-reopen',current.id,current.revision);
  await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Attempt stale frozen matches'},'bank-payment-stale',current.id,current.revision+1),(e:any)=>['BANK_PREPARATION_SOURCES_CHANGED','BANK_PREPARATION_SOURCE_CHANGED','INVALID_BANK_PREPARATION'].includes(e.code));
  await bankPreparationManifest(db.pool,f.writer);
 }finally{await db.close();}
});
