import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {authenticateTest,tenantBId,entityBId,branchBId,branchA2Id} from './helpers/principals.js';
import {bankReviewFixture} from './helpers/bank-review-fixture.js';
import {shiftDay} from './helpers/vendor-statement-fixture.js';
import {createApp} from '../src/http/app.js';
import {createRecord} from '../src/commands/receipt.js';
import {verifyRestore} from '../scripts/verify-restore.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';
import {bankReviewCommand as command,bankReviewRead as read} from '../src/bank-reviews/service.js';
import {bankReviewManifest} from '../src/bank-reviews/manifest.js';
import {bankPreparationCommand as preparationCommand} from '../src/bank-preparation/service.js';
import {disbursementCommand} from '../src/disbursements/service.js';
import {uploadDocument} from '../src/documents/service.js';
import {receiptScanner} from './helpers/material-receipt-fixture.js';

process.env.ROOF_SHADOW_POSTING='synthetic_only';
process.env.ROOF_DISBURSEMENT_SHADOW_POSTING='synthetic_only';
const reviewError=(e:any)=>typeof e?.code==='string'&&(e.code.startsWith('BANK_REVIEW_')||e.code==='INVALID_BANK_REVIEW');

// Reproduce a transfer made before the current guard existed; never use this in application code.
async function legacyBranchTransfer(db:any,ctx:any,id:string,revision:number,branchId:string){
 const result=await withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.job SET branch_id=$1,revision=revision+1,updated_at=clock_timestamp() WHERE tenant_id=$2 AND entity_id=$3 AND id=$4 AND revision=$5 RETURNING id',[branchId,ctx.tenantId,ctx.entityId,id,revision]));
 assert.equal(result.rowCount,1);
}

test('bank review routes reject anonymous access before database use',async()=>{
 const pool=new Pool(),app=createApp({pool,authenticate:authenticateTest});
 try{for(const path of ['/v1/bank-reviews','/v1/bank-reviews/sources','/v1/bank-reviews/10000000-0000-4000-8000-000000000099/versions','/v1/bank-reviews/10000000-0000-4000-8000-000000000099/export'])assert.equal((await app.inject(path)).statusCode,401);}finally{await app.close();await pool.end();}
});

test('inherited historical private proof branches remain protected after the evidence job moves to an allowed branch',async()=>{
 const db=await setupDatabase();try{
  const f=await bankReviewFixture(db);assert.notEqual(f.job.branchId,branchA2Id);
  const evidenceJob=(await createRecord(db.pool,f.writer,{kind:'jobs',key:'review-historical-evidence-job',payload:{branchId:branchA2Id,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'REVIEW-HISTORICAL-EVIDENCE',name:'Synthetic branch-specific bank proof'}})).result.record;
  const file=(await uploadDocument(db.pool,f.writer,{jobId:evidenceJob.id,key:'review-historical-proof',filename:'review-private-proof.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n')},{scanner:receiptScanner})).result,proof={jobId:evidenceJob.id,documentId:file.document.id,versionId:file.version.id};
  const period=await f.preparePeriod({rows:[{externalId:'REVIEW-HISTORICAL-250',amountCents:'250'}],bankOpeningCents:'10000',bankClosingCents:'10250',bookOpeningCents:'10000'},'review-historical');
  const source=await f.getBank(period.reconciliation.id);await preparationCommand(db.pool,f.writer,'revise',{reason:'Pin the original branch-specific private proof'},'review-historical-source-revise',source.id,source.revision);
  await preparationCommand(db.pool,f.writer,'update',{data:{...source.data,documents:[proof]}},'review-historical-source-proof',source.id,source.revision+1);const sourceAcceptance=await f.approveBank(source.id,source.revision+2,'review-historical-source');
  await legacyBranchTransfer(db,f.writer,evidenceJob.id,1,f.job.branchId);
  const data=f.reviewData({id:source.id,versionId:sourceAcceptance.result.versionId}),first=await f.createReview(data,'review-historical-create'),review=first.result.record;
  assert.equal(review.packet.source.snapshot.packet.documents[0].branchId,branchA2Id);
  assert.ok([...review.packet.documents,...review.packet.sourceProofs].every((d:any)=>d.branchId===f.job.branchId));
  await command(db.pool,f.writer,'update',{data:{...data,dispositions:f.dispositionsFor(review,f.day)}},'review-historical-classify',review.id,1);await f.approveReview(review.id,2,'review-historical');
  const exported=await read(db.pool,f.writer,'export',{id:review.id});
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchA2Id]));await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=array_remove(branch_ids,$2::uuid) WHERE id=$1',[f.writer.subject,branchA2Id]);
  try{
   for(const kind of ['list','sources','get','versions','export'] as const)await assert.rejects(read(db.pool,f.writer,kind,{id:review.id}),{code:'FORBIDDEN'});
   await assert.rejects(f.createReview(data,'review-historical-create'),{code:'FORBIDDEN'});
   const current=await withScope(db.owner,f.writer,c=>c.query('SELECT revision FROM roof_ops.bank_review_record WHERE id=$1',[review.id]));await assert.rejects(command(db.pool,f.writer,'revise',{reason:'Revoked historical proof branch'},'review-historical-revise',review.id,current.rows[0].revision),{code:'FORBIDDEN'});
  }finally{await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[f.writer.subject,f.writer.branchIds]);}
  assert.deepEqual(await read(db.pool,f.writer,'export',{id:review.id}),exported);
 }finally{await db.close();}
});

test('bank exceptions require complete follow-up and independent review, preserve replay/current scope, and recover private evidence atomically',async()=>{
 const db=await setupDatabase();try{
  const f=await bankReviewFixture(db),period=await f.preparePeriod({rows:[{externalId:'REVIEW-250',amountCents:'250'}],bankOpeningCents:'10000',bankClosingCents:'10250',bookOpeningCents:'10000'},'review-one');
  const data=f.reviewData(period.reconciliationPin),first=await f.createReview(data,'review-create-once'),r=first.result.record;
  assert.equal(r.packet.calculation.closingOutstanding.length,1);assert.equal(r.packet.calculation.unclassifiedKeys.length,1);assert.equal(r.packet.calculation.totals.rawDifferenceCents,'250');
  const replay=await f.createReview(data,'review-create-once');assert.equal(replay.replayed,true);assert.equal(replay.result.versionId,first.result.versionId);
  await assert.rejects(f.createReview({...data,title:'Other input'},'review-create-once'),{code:'IDEMPOTENCY_CONFLICT'});
  await assert.rejects(read(db.pool,f.writer,'export',{id:r.id}),{code:'BANK_REVIEW_NOT_ACCEPTED'});
  await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Missing classifications'},'review-incomplete',r.id,1),reviewError);
  const complete={...data,dispositions:f.dispositionsFor(r,f.day,'interest')};
  const updates=await Promise.allSettled([command(db.pool,f.writer,'update',{data:complete},'review-update-a',r.id,1),command(db.pool,f.writer,'update',{data:{...complete,title:'Concurrent conflicting title'}},'review-update-b',r.id,1)]);
  assert.equal(updates.filter(x=>x.status==='fulfilled').length,1);assert.equal((updates.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.code,'REVISION_CONFLICT');
  let current=await f.getReview(r.id);await command(db.pool,f.writer,'submit',{reason:'Evidence-backed interest follow-up ready'},'review-submit',r.id,current.revision);current=await f.getReview(r.id);
  await assert.rejects(command(db.pool,f.writer,'accept',{reason:'Self review',sha256:current.sha256},'review-self',r.id,current.revision),{code:'SEPARATE_REVIEWER_REQUIRED'});
  await assert.rejects(command(db.pool,f.reviewer,'accept',{reason:'Wrong basis',sha256:'0'.repeat(64)},'review-hash',r.id,current.revision),{code:'PREVIEW_CONFLICT'});
  const acceptance={reason:'Independent exact exception review; classification posts nothing',sha256:current.sha256},accepted=await command(db.pool,f.reviewer,'accept',acceptance,'review-accept-once',r.id,current.revision),again=await command(db.pool,f.reviewer,'accept',acceptance,'review-accept-once',r.id,current.revision);
  assert.equal(again.replayed,true);assert.equal(again.result.versionId,accepted.result.versionId);
  const exported:any=await read(db.pool,f.writer,'export',{id:r.id});assert.equal(exported.preparation.preparationReviewed,true);assert.equal(exported.externallyReconciled,false);assert.equal(exported.bankClearanceVerified,false);assert.equal(exported.productionPosting,false);assert.equal(exported.preparation.calculation.closingOutstanding.length,1);assert.equal(exported.preparation.calculation.dispositions[0].classification,'interest');
  assert.equal((await read(db.pool,f.writer,'sources') as any).reconciliations.length,1);
  await assert.rejects(withScope(db.pool,f.writer,c=>c.query("UPDATE roof_ops.bank_review_version SET reason='forbidden' WHERE record_id=$1",[r.id])),{code:'42501'});
  assert.equal((await withScope(db.pool,{...f.writer,tenantId:tenantBId,entityId:entityBId,branchIds:[branchBId]},c=>c.query('SELECT * FROM roof_ops.bank_review_record'))).rowCount,0);
  await assert.rejects(read(db.pool,{...f.writer,branchIds:[]},'list'),{code:'FINANCE_ENTITY_SCOPE'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'bank-reviews:export') WHERE id=$1",[f.writer.subject]);await assert.rejects(read(db.pool,f.writer,'export',{id:r.id}),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(array_remove(grants,'bank-reviews:read'),'bank-reviews:export') WHERE id=$1",[f.writer.subject]);await assert.rejects(f.createReview(data,'review-create-once'),{code:'FORBIDDEN'});await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'bank-reviews:read') WHERE id=$1",[f.writer.subject]);
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[f.job.branchId]));await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=array_remove(branch_ids,$2::uuid) WHERE id=$1',[f.writer.subject,f.job.branchId]);
  try{for(const kind of ['list','sources','get','versions','export'] as const)await assert.rejects(read(db.pool,f.writer,kind,{id:r.id}),{code:'FORBIDDEN'});await assert.rejects(f.createReview(data,'review-create-once'),{code:'FORBIDDEN'});}finally{await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[f.job.branchId]));await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[f.writer.subject,f.writer.branchIds]);}
  current=await f.getReview(r.id);await command(db.pool,f.writer,'revise',{reason:'Explicit pending follow-up correction'},'review-revise',r.id,current.revision);current=await f.getReview(r.id);
  const before=await bankReviewManifest(db.pool,f.writer),atomicData={...current.data,title:'Atomic corrected follow-up'};
  await db.owner.query("CREATE FUNCTION roof_ops.reject_bank_review_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic bank review history failure'; END $$");await db.owner.query('CREATE TRIGGER reject_bank_review_history BEFORE INSERT ON roof_ops.bank_review_version FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_bank_review_history()');
  try{await assert.rejects(command(db.pool,f.writer,'update',{data:atomicData},'review-atomic-retry',r.id,current.revision),{code:'SERVICE_UNAVAILABLE'});assert.deepEqual(await bankReviewManifest(db.pool,f.writer),before);}finally{await db.owner.query('DROP TRIGGER reject_bank_review_history ON roof_ops.bank_review_version');await db.owner.query('DROP FUNCTION roof_ops.reject_bank_review_history()');}
  const atomic=await command(db.pool,f.writer,'update',{data:atomicData},'review-atomic-retry',r.id,current.revision);assert.equal(atomic.replayed,false);const noOp=await command(db.pool,f.reviewer,'update',{data:atomic.result.record.data},'review-noop-preparer',r.id,atomic.result.record.revision);assert.equal(noOp.result.record.preparedBy,f.writer.subject);
  const request:any={kind:'jobs',key:'review-restore-job',payload:{branchId:f.job.branchId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'BANK-REVIEW-REPLAY',name:'Synthetic bank review recovery replay',state:'draft'}};await createRecord(db.pool,f.ctx,request);
  const restored:any=await verifyRestore({collectionCoverage:{mode:'legacy_not_checked'},context:f.writer,replayContext:f.ctx,request,replaceSyntheticSchema:true});assert.equal(restored.bankReviewMatch,true);assert.equal(restored.bankReviewRecords,1);assert.equal(restored.documentsMatch,true);
  const saved=await bankReviewManifest(db.pool,f.writer);
  await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.document_content SET bytes=decode('74616d7065726564','hex') WHERE id=(SELECT object_id FROM roof_ops.document_version WHERE id=$1)",[period.source.ref.versionId]));
  await assert.rejects(bankReviewManifest(db.pool,f.writer),(e:any)=>typeof e.code==='string'&&e.code.endsWith('_INTEGRITY'));
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.document_content SET bytes=$2 WHERE id=(SELECT object_id FROM roof_ops.document_version WHERE id=$1)',[period.source.ref.versionId,period.source.bytes]));assert.deepEqual(await bankReviewManifest(db.pool,f.writer),saved);
  await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.document_version SET scan_engine='tampered-bank-review-verdict' WHERE id=$1",[period.source.ref.versionId]));await assert.rejects(bankReviewManifest(db.pool,f.writer),(e:any)=>typeof e.code==='string'&&e.code.endsWith('_INTEGRITY'));
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.document_version SET scan_engine=$2 WHERE id=$1',[period.source.ref.versionId,period.source.file.version.scanEngine]));assert.deepEqual(await bankReviewManifest(db.pool,f.writer),saved);
 }finally{await db.close();}
});

test('adjacent bank review chains reserve a single successor and preserve frozen exports when prior review or source pins change',async()=>{
 const db=await setupDatabase(),parallel=new Pool({connectionString:databaseEnvironment().databaseUrl,max:2});try{
  const f=await bankReviewFixture(db),yesterday=shiftDay(f.day,-1),p1=await f.preparePeriod({day:yesterday,rows:[{externalId:'CHAIN-FIRST-250',amountCents:'250'}],bankOpeningCents:'10000',bankClosingCents:'10250',bookOpeningCents:'10000'},'review-chain-first');
  const r1=(await f.createReview(f.reviewData(p1.reconciliationPin),'review-chain-first')).result.record,classified1={...r1.data,dispositions:f.dispositionsFor(r1,yesterday)};await command(db.pool,f.writer,'update',{data:classified1},'review-chain-first-classify',r1.id,1);const a1=await f.approveReview(r1.id,2,'review-chain-first');
  const p2=await f.preparePeriod({rows:[{externalId:'CHAIN-NEXT-FEE',amountCents:'-100'}],bankOpeningCents:'10250',bankClosingCents:'10150',bookOpeningCents:'10000'},'review-chain-next');
  const data=f.reviewData(p2.reconciliationPin,{previousReviewId:r1.id,previousReviewVersionId:a1.result.versionId,openingDeclaration:''});
  const race=await Promise.allSettled([command(parallel,f.writer,'create',{kind:'review',data},'review-chain-race-a'),command(parallel,f.reviewer,'create',{kind:'review',data},'review-chain-race-b')]);assert.equal(race.filter(x=>x.status==='fulfilled').length,1);assert.ok(['BANK_REVIEW_DUPLICATE','BANK_REVIEW_FORK','DUPLICATE_RECORD'].includes((race.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.code));
  const r2=(race.find(x=>x.status==='fulfilled') as PromiseFulfilledResult<any>).value.result.record;assert.equal(r2.packet.calculation.openingItems.length,1);assert.equal(r2.packet.calculation.closingOutstanding.length,2);assert.equal(r2.packet.calculation.totals.rawDifferenceCents,'150');assert.equal(r2.packet.calculation.totals.residualDifferenceCents,'0');
  await assert.rejects(command(db.pool,f.writer,'update',{data:{...data,previousReviewId:null,previousReviewVersionId:null,openingDeclaration:'New genesis would erase inherited items'}},'review-chain-identity',r2.id,1),{code:'BANK_REVIEW_IDENTITY'});
  const complete={...data,dispositions:f.dispositionsFor(r2,f.day)};await command(db.pool,f.writer,'update',{data:complete},'review-chain-next-classify',r2.id,1);await f.approveReview(r2.id,2,'review-chain-next');const frozen=await read(db.pool,f.writer,'export',{id:r2.id});
  await command(db.pool,f.writer,'revise',{reason:'Pending predecessor follow-up correction'},'review-prior-pending',r1.id,4);assert.deepEqual(await read(db.pool,f.writer,'export',{id:r2.id}),frozen);
  const current=await f.getReview(r2.id);await command(db.pool,f.writer,'revise',{reason:'Review changed predecessor explicitly'},'review-child-revise',r2.id,current.revision);await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Prior now pending'},'review-child-stale',r2.id,current.revision+1),reviewError);
  await bankReviewManifest(db.pool,f.writer);
 }finally{await parallel.end();await db.close();}
});

test('real carried supplier book item matches once across periods and exact reversal pairing changes preparation without posting or clearance',async t=>{
 const db=await setupDatabase();try{
  const f=await bankReviewFixture(db,{payment:true}),yesterday=shiftDay(f.day,-1);
  if(yesterday.slice(0,7)!==f.day.slice(0,7)){t.skip('Retrospective supplier fixture needs a prior day inside the existing open month');return;}
  const payment=(await f.create('payment',f.paymentData(f.preparationPolicy,{title:'Retrospective outstanding supplier payment',reference:'carry-payment-3000',externalReference:'carry-check-3000',paymentDate:yesterday,amountCents:'3000'}),'review-carry-payment')).result.record,pa=await f.approve(payment.id),pin={id:payment.id,versionId:pa.result.versionId};
  const entry=(await f.createPosting('entry',f.postingEntry(pin,{accountingDate:yesterday}),'review-carry-posting')).result.record;await f.approvePosting(entry.id);const posted=await f.postPosting(entry.id),bookKey='book:payment:'+posted.result.journalId;
  const p1=await f.preparePeriod({day:yesterday,rows:[{externalId:'CARRY-FIRST-250',amountCents:'250'}],bankOpeningCents:'10000',bankClosingCents:'10250',bookOpeningCents:'10000'},'review-carry-first');
  const r1=(await f.createReview(f.reviewData(p1.reconciliationPin),'review-carry-first')).result.record;assert.equal(r1.packet.calculation.closingOutstanding.length,2);assert.equal(r1.packet.calculation.totals.rawDifferenceCents,'3250');
  await command(db.pool,f.writer,'update',{data:{...r1.data,dispositions:f.dispositionsFor(r1,yesterday)}},'review-carry-first-classify',r1.id,1);const a1=await f.approveReview(r1.id,2,'review-carry-first');
  const p2=await f.preparePeriod({rows:[{externalId:'CARRY-OBSERVED-3000',amountCents:'-3000'},{externalId:'CARRY-CURRENT-6000',amountCents:'-6000'}],bankOpeningCents:'10250',bankClosingCents:'1250',bookOpeningCents:'7000',matches:[{externalId:'CARRY-CURRENT-6000',ledger:'payment',journalId:f.paymentPost.result.journalId}]},'review-carry-next'),line=p2.imported.packet.lines.find((l:any)=>l.externalId==='CARRY-OBSERVED-3000'),bankKey='bank:'+p2.importPin.versionId+':'+line.lineId;
  const data=f.reviewData(p2.reconciliationPin,{previousReviewId:r1.id,previousReviewVersionId:a1.result.versionId,openingDeclaration:'',matches:[{bankKey,bookKey}]}),r2=(await f.createReview(data,'review-carry-next')).result.record;
  assert.equal(r2.packet.calculation.matches.length,1);assert.equal(r2.packet.calculation.closingOutstanding.length,1);assert.equal(r2.packet.calculation.closingOutstanding[0].amountCents,'250');assert.equal(r2.packet.calculation.totals.rawDifferenceCents,'250');assert.equal(r2.packet.calculation.totals.residualDifferenceCents,'0');
  await command(db.pool,f.writer,'update',{data:{...data,dispositions:f.dispositionsFor(r2,f.day)}},'review-carry-next-classify',r2.id,1);await f.approveReview(r2.id,2,'review-carry-next');const frozen:any=await read(db.pool,f.writer,'export',{id:r2.id});assert.equal(frozen.bankClearanceVerified,false);
  const reversal=(await f.createPosting('reversal',f.postingReversal(posted.result.journalId),'review-carry-reversal')).result.record;await f.approvePosting(reversal.id);const reversed=await f.postPosting(reversal.id);
  assert.deepEqual(await read(db.pool,f.writer,'export',{id:r2.id}),frozen);let current=await f.getReview(r2.id);await command(db.pool,f.writer,'revise',{reason:'Explicit follow-up after linked book reversal'},'review-carry-revise',r2.id,current.revision);await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Stale statement book basis'},'review-carry-stale',r2.id,current.revision+1),reviewError);
  const source=await f.getBank(p2.reconciliation.id);await preparationCommand(db.pool,f.writer,'revise',{reason:'Refresh exact source comparison after reversal'},'review-source-revise',source.id,source.revision);await preparationCommand(db.pool,f.writer,'update',{data:source.data},'review-source-refresh',source.id,source.revision+1);const refreshed=await f.approveBank(source.id,source.revision+2,'review-source-refresh');
  current=await f.getReview(r2.id);const unpaired={...data,reconciliationVersionId:refreshed.result.versionId,matches:[],dispositions:[]};await command(db.pool,f.writer,'update',{data:unpaired},'review-unpaired',r2.id,current.revision);current=await f.getReview(r2.id);assert.ok(current.packet.calculation.invalidBookKeys.length>0);await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Unpaired reversed book items'},'review-unpaired-submit',r2.id,current.revision),reviewError);
  const paired={...unpaired,reversalPairs:[{bookKey,reversalKey:'book:payment:'+reversed.result.journalId,reason:'Exact linked opposite journal reversal; comparison pair only'}]};await command(db.pool,f.writer,'update',{data:paired},'review-paired',r2.id,current.revision);current=await f.getReview(r2.id);assert.equal(current.packet.calculation.invalidBookKeys.length,0);assert.equal(current.packet.calculation.reversalPairs.length,1);assert.equal(current.packet.calculation.totals.rawDifferenceCents,'-2750');assert.equal(current.packet.calculation.totals.residualDifferenceCents,'0');
  await command(db.pool,f.writer,'update',{data:{...paired,dispositions:f.dispositionsFor(current,f.day)}},'review-paired-classified',r2.id,current.revision);current=await f.getReview(r2.id);await f.approveReview(r2.id,current.revision,'review-paired');const after:any=await read(db.pool,f.writer,'export',{id:r2.id});assert.equal(after.productionPosting,false);assert.equal(after.preparation.calculation.reversalPairs.length,1);await bankReviewManifest(db.pool,f.writer);
  const paymentSource=await f.get(f.paymentPin.id);await disbursementCommand(db.pool,f.writer,'revise',{reason:'Pending current matched payment correction'},'review-payment-pending',paymentSource.id,paymentSource.revision);assert.deepEqual(await read(db.pool,f.writer,'export',{id:r2.id}),after);current=await f.getReview(r2.id);await command(db.pool,f.writer,'revise',{reason:'Refresh current matched source correction'},'review-pending-revise',r2.id,current.revision);await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Invalid current source match'},'review-pending-submit',r2.id,current.revision+1),reviewError);await bankReviewManifest(db.pool,f.writer);
 }finally{await db.close();}
});
