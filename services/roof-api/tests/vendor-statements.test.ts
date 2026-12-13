import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {authenticateTest,tenantBId,entityBId,branchBId} from './helpers/principals.js';
import {vendorStatementFixture,shiftDay} from './helpers/vendor-statement-fixture.js';
import {createApp} from '../src/http/app.js';
import {createRecord} from '../src/commands/receipt.js';
import {databaseEnvironment} from '../src/config.js';
import {verifyRestore} from '../scripts/verify-restore.js';
import {withScope} from '../src/db/scope.js';
import {vendorStatementCommand as command,vendorStatementRead as read} from '../src/vendor-statements/service.js';
import {vendorStatementManifest} from '../src/vendor-statements/manifest.js';
import {disbursementShadowRead} from '../src/disbursement-shadow/service.js';
import {disbursementCommand} from '../src/disbursements/service.js';
import {shadowRead} from '../src/shadow/service.js';
import {openingCommand} from '../src/openings/service.js';
process.env.ROOF_SHADOW_POSTING='synthetic_only';
process.env.ROOF_DISBURSEMENT_SHADOW_POSTING='synthetic_only';

test('supplier statement routes are present behind authentication',async()=>{
 const db=await setupDatabase(),app=createApp({pool:db.pool,authenticate:authenticateTest});
 try{for(const path of ['/v1/supplier-statements','/v1/supplier-statements/report','/v1/supplier-statements/sources'])assert.equal((await app.inject(path)).statusCode,401);}finally{await app.close();await db.close();}
});

test('posted supplier bill, payment and partial application tie exactly without changing upstream ledgers',async()=>{
 const db=await setupDatabase();try{
  const f=await vendorStatementFixture(db),beforeAp=await shadowRead(db.pool,f.writer,'report'),beforePayments=await disbursementShadowRead(db.pool,f.writer,'report');
  const r=(await f.createStatement()).result.record,p=r.packet;
  assert.equal(p.purpose,'synthetic_supplier_statement');assert.equal(p.engine,'supplier-statement-v1');assert.equal(p.vendor.id,f.vendor.id);assert.ok(p.vendor.versionId&&p.vendor.sha256&&p.vendor.snapshot);
  assert.deepEqual(p.balances,{billRecognizedCents:'5450',vendorCreditRecognizedCents:'0',paymentRecognizedCents:'6000',paymentAppliedCents:'5000',vendorCreditAppliedCents:'0',unappliedPaymentsCents:'1000',unallocatedVendorCreditsCents:'0',billRemainingCents:'450',apMovementCents:'450'});
  assert.deepEqual(p.control,{apMovementCents:'450',billRemainingLessUnallocatedVendorCreditsCents:'450',differenceCents:'0',matched:true});assert.equal(p.bills.length,1);assert.equal(p.bills[0].payableId,f.bill.id);assert.equal(p.bills[0].remainingCents,'450');assert.ok(p.bills[0].reference);assert.equal(p.activity.length,3);assert.equal(p.excluded.length,0);assert.equal(p.sourceStatus.sources.length,3);assert.ok(p.sourceStatus.sources.every((x:any)=>x.status==='current_version_posted'));assert.equal(p.openingBalanceKnown,false);
  await f.approveStatement(r.id);
  assert.deepEqual(await shadowRead(db.pool,f.writer,'report'),beforeAp);assert.deepEqual(await disbursementShadowRead(db.pool,f.writer,'report'),beforePayments);
  const report:any=await read(db.pool,f.writer,'report');assert.equal(report.acceptedCount,1);assert.equal(report.vendors.length,1);assert.equal(report.vendors[0].apMovementCents,'450');assert.equal(report.paymentReleased,false);assert.equal(report.bankClearanceVerified,false);assert.equal(report.financialStatementsReconciled,false);
  await vendorStatementManifest(db.pool,f.writer);
 }finally{await db.close();}
});

test('supplier cutoff is explicit and future or invalid dates are rejected',async()=>{
 const db=await setupDatabase();try{
  const f=await vendorStatementFixture(db);
  await assert.rejects(f.createStatement(f.statementData(shiftDay(f.day,1))),{code:'VENDOR_STATEMENT_CUTOFF'});await assert.rejects(f.createStatement(f.statementData('2026-02-30')),{code:'VENDOR_STATEMENT_CUTOFF'});
  const p=(await f.createStatement(f.statementData(shiftDay(f.day,-1)))).result.record.packet;
  assert.equal(p.activity.length,0);assert.equal(p.excluded.length,3);assert.equal(p.balances.apMovementCents,'0');assert.equal(p.bills.length,0);assert.equal(p.control.matched,true);assert.ok(p.sourceStatus.sources.every((x:any)=>x.status==='posted_after_cutoff'));
  await assert.rejects(f.createStatement(f.statementData(f.day,{vendorId:crypto.randomUUID()})),{code:'VENDOR_STATEMENT_VENDOR'});
 }finally{await db.close();}
});

test('a real DB-backed vendor-credit allocation counts credit recognition once and follows its funding credit journal',async()=>{
 const db=await setupDatabase();try{
  const f=await vendorStatementFixture(db),credit=await f.postVendorCredit(),before=(await f.createStatement()).result.record.packet;
  assert.equal(before.balances.vendorCreditRecognizedCents,'5450');assert.equal(before.balances.apMovementCents,'-5000');
  await f.postCreditApplication(credit,'300');
  const r=(await f.createStatement()).result.record,p=r.packet;
  assert.equal(p.balances.apMovementCents,'-5000');assert.equal(p.balances.vendorCreditAppliedCents,'300');assert.equal(p.balances.unallocatedVendorCreditsCents,'5150');assert.equal(p.balances.billRemainingCents,'150');assert.equal(p.balances.unappliedPaymentsCents,'1000');assert.equal(p.control.matched,true);assert.equal(p.sourceStatus.invalidDependencyCount,0);
  assert.equal(p.credits[0].journalId,credit.journalId);assert.equal(p.credits[0].allocatedCents,'300');assert.equal(p.bills[0].vendorCreditAppliedCents,'300');
  await f.approveStatement(r.id);await vendorStatementManifest(db.pool,f.writer);
 }finally{await db.close();}
});

test('supplier statements need independent exact-hash acceptance and replay a committed command without duplicates',async()=>{
 const db=await setupDatabase();try{
  const f=await vendorStatementFixture(db),data=f.statementData(),first=await f.createStatement(data,'vs-create-once'),r=first.result.record;
  const replay=await f.createStatement(data,'vs-create-once');assert.equal(replay.replayed,true);assert.equal(replay.result.versionId,first.result.versionId);await assert.rejects(f.createStatement({...data,title:'Other input'},'vs-create-once'),{code:'IDEMPOTENCY_CONFLICT'});
  await assert.rejects(read(db.pool,f.writer,'export',{id:r.id}),{code:'VENDOR_STATEMENT_NOT_ACCEPTED'});
  await command(db.pool,f.writer,'submit',{reason:'Ready'},'vs-independent-submit',r.id,1);const current=await f.getStatement(r.id);
  await assert.rejects(command(db.pool,f.writer,'accept',{reason:'Self acceptance',sha256:current.sha256},'vs-self',r.id,2),{code:'SEPARATE_REVIEWER_REQUIRED'});
  await assert.rejects(command(db.pool,f.reviewer,'accept',{reason:'Wrong hash',sha256:'0'.repeat(64)},'vs-bad-hash',r.id,2),{code:'PREVIEW_CONFLICT'});
  const input={reason:'Independent supplier review',sha256:current.sha256},accepted=await command(db.pool,f.reviewer,'accept',input,'vs-accept-once',r.id,2),again=await command(db.pool,f.reviewer,'accept',input,'vs-accept-once',r.id,2);assert.equal(again.replayed,true);assert.equal(again.result.versionId,accepted.result.versionId);
  await assert.rejects(command(db.pool,f.writer,'update',{data:{...data,title:'Edit accepted'}},'vs-edit-accepted',r.id,3),{code:'VENDOR_STATEMENT_FROZEN'});
  const e:any=await read(db.pool,f.writer,'export',{id:r.id});assert.equal(e.statement.bookAuthority,'quickbooks');assert.equal(e.statement.productionBalance,false);assert.equal(e.statement.externallyReconciled,false);assert.equal(e.statement.delivered,false);assert.equal(e.statement.paymentReleased,false);assert.equal(e.statement.preparedBy,f.writer.subject);assert.equal(e.statement.reviewedBy,f.reviewer.subject);assert.equal(e.versions.length,3);assert.ok(e.statement.disclosures.some((x:string)=>/counted once/.test(x)));
  await withScope(db.pool,f.writer,async c=>{const counts=(await c.query('SELECT (SELECT count(*)::int FROM roof_ops.vendor_statement_record) records,(SELECT count(*)::int FROM roof_ops.vendor_statement_version) versions,(SELECT count(*)::int FROM roof_ops.vendor_statement_command) commands')).rows[0];assert.deepEqual(counts,{records:1,versions:3,commands:3});});
 }finally{await db.close();}
});

test('concurrent supplier commands serialize same-key replay, stale revisions and atomic immutable-write rollback',async()=>{
 const db=await setupDatabase();try{
  const f=await vendorStatementFixture(db),data=f.statementData();
  const concurrent=await Promise.all([f.createStatement(data,'vs-concurrent-create'),f.createStatement(data,'vs-concurrent-create')]);
  assert.equal(concurrent.filter(r=>r.replayed).length,1);assert.equal(concurrent[0]!.result.record.id,concurrent[1]!.result.record.id);assert.equal(concurrent[0]!.result.versionId,concurrent[1]!.result.versionId);
  const r=concurrent[0]!.result.record;
  const updates=await Promise.allSettled([command(db.pool,f.writer,'update',{data:{...data,title:'Concurrent title one'}},'vs-concurrent-update-1',r.id,1),command(db.pool,f.writer,'update',{data:{...data,title:'Concurrent title two'}},'vs-concurrent-update-2',r.id,1)]);
  assert.equal(updates.filter(x=>x.status==='fulfilled').length,1);const rejected=updates.find(x=>x.status==='rejected') as PromiseRejectedResult;assert.equal(rejected.reason.code,'REVISION_CONFLICT');
  const current=await f.getStatement(r.id);assert.equal(current.revision,2);
  const before=await vendorStatementManifest(db.pool,f.writer);
  await db.owner.query("CREATE FUNCTION roof_ops.reject_vendor_statement_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic supplier statement immutable write failure'; END $$");
  await db.owner.query('CREATE TRIGGER reject_vendor_statement_history BEFORE INSERT ON roof_ops.vendor_statement_version FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_vendor_statement_history()');
  try{
   await assert.rejects(command(db.pool,f.writer,'update',{data:{...data,title:'Must roll back with history failure'}},'vs-rollback-update',r.id,2),{code:'SERVICE_UNAVAILABLE'});
   assert.deepEqual(await vendorStatementManifest(db.pool,f.writer),before);assert.equal((await f.getStatement(r.id)).revision,2);
  }finally{await db.owner.query('DROP TRIGGER reject_vendor_statement_history ON roof_ops.vendor_statement_version');await db.owner.query('DROP FUNCTION roof_ops.reject_vendor_statement_history()');}
  const retried=await command(db.pool,f.writer,'update',{data:{...data,title:'Must roll back with history failure'}},'vs-rollback-update',r.id,2);assert.equal(retried.replayed,false);assert.equal(retried.result.record.revision,3);
 }finally{await db.close();}
});

test('new reversals make a frozen supplier basis stale and pending source corrections stay visible',async()=>{
 const db=await setupDatabase();try{
  const f=await vendorStatementFixture(db),stale=(await f.createStatement()).result.record;
  const rev=(await f.createPosting('reversal',f.postingReversal(f.applicationPost!.result.journalId!))).result.record;await f.approvePosting(rev.id);await f.postPosting(rev.id);
  await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Try stale basis'},'vs-stale-submit',stale.id,1),{code:'VENDOR_STATEMENT_SOURCES_CHANGED'});
  const fresh=(await f.createStatement()).result.record;assert.notEqual(fresh.packet.basisSha256,stale.packet.basisSha256);assert.equal(fresh.packet.balances.apMovementCents,'5450');assert.equal(fresh.packet.balances.unappliedPaymentsCents,'6000');assert.equal(fresh.packet.sourceStatus.reversedCount,1);assert.equal(fresh.packet.control.matched,true);
  const source:any=await f.get(f.paymentPin.id);await disbursementCommand(db.pool,f.writer,'revise',{reason:'Retain a pending payment correction'},'vs-revise-source',source.id,source.revision);
  const corrected=(await f.createStatement()).result.record.packet;assert.equal(corrected.sourceStatus.pendingCorrectionCount,1);assert.ok(corrected.sourceStatus.sources.some((x:any)=>x.id===source.id&&x.status==='pending_correction'));assert.equal(corrected.balances.paymentRecognizedCents,'6000');
 }finally{await db.close();}
});

test('current grants, full branch authority and forced RLS protect supplier statements and command replay',async()=>{
 const db=await setupDatabase();try{
  const f=await vendorStatementFixture(db),data=f.statementData(),r=(await f.createStatement(data,'vs-grant-create')).result.record;await f.approveStatement(r.id);
  const other={...f.writer,tenantId:tenantBId,entityId:entityBId,branchIds:[branchBId]};
  const hidden=await withScope(db.pool,other,c=>c.query('SELECT id FROM roof_ops.vendor_statement_record WHERE id=$1',[r.id]));assert.equal(hidden.rowCount,0);
  const policies=(await db.owner.query("SELECT count(*)::int count FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='roof_ops' AND c.relname=ANY($1::text[]) AND c.relrowsecurity AND c.relforcerowsecurity",[['vendor_statement_record','vendor_statement_version','vendor_statement_command']])).rows[0];assert.equal(policies.count,3);
  await assert.rejects(withScope(db.pool,f.writer,c=>c.query("UPDATE roof_ops.vendor_statement_version SET reason='runtime mutation' WHERE record_id=$1",[r.id])),{code:'42501'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'supplier-statements:export') WHERE id=$1",[f.writer.subject]);await assert.rejects(read(db.pool,f.writer,'export',{id:r.id}),{code:'FORBIDDEN'});await assert.rejects(vendorStatementManifest(db.pool,f.writer),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(array_remove(grants,'disbursement-shadow:read'),'supplier-statements:export') WHERE id=$1",[f.writer.subject]);await assert.rejects(f.getStatement(r.id),{code:'FORBIDDEN'});await assert.rejects(f.createStatement(data,'vs-grant-create'),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'disbursement-shadow:read') WHERE id=$1",[f.writer.subject]);await assert.rejects(read(db.pool,{...f.writer,branchIds:[]},'list'),{code:'FINANCE_ENTITY_SCOPE'});assert.equal((await read(db.pool,f.writer,'list') as any).records.length,1);
 }finally{await db.close();}
});

test('supplier openings are pinned beside movement and historical opening visibility also guards replay and export',async()=>{
 const db=await setupDatabase();try{
  const f=await vendorStatementFixture(db),opening=(await f.createOpening()).result.record;await f.approveOpening(opening.id);
  const data=f.statementData(),r=(await f.createStatement(data,'vs-opening-create')).result.record;assert.equal(r.packet.opening.applied,true);assert.equal(r.packet.opening.closingApCents,'9450');assert.equal(r.packet.opening.closingUnappliedPaymentsCents,'1500');assert.equal(r.packet.bills.length,1);await f.approveStatement(r.id);
  const old:any=await read(db.pool,f.writer,'export',{id:r.id}),decl=await f.getOpening(opening.id);await openingCommand(db.pool,f.writer,'revise',{reason:'Reopen declared supplier opening'},'vs-opening-revise',decl.id,decl.revision);
  assert.deepEqual((await read(db.pool,f.writer,'export',{id:r.id}) as any).statement.opening,old.statement.opening);
  await command(db.pool,f.writer,'revise',{reason:'Prepare without a current accepted opening'},'vs-opening-statement-revise',r.id,3);
  const revisedData={...data,title:'Revised supplier statement with unknown opening'};await command(db.pool,f.writer,'update',{data:revisedData},'vs-opening-statement-update',r.id,4);await f.approveStatement(r.id,5,'vs-opening-new-review');
  assert.equal((await f.getStatement(r.id)).packet.opening.applied,false);await vendorStatementManifest(db.pool,f.writer);
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'openings:read') WHERE id=$1",[f.writer.subject]);
  assert.equal((await f.getStatement(r.id)).packet.opening.applied,false);
  for(const kind of ['versions','export'] as const)await assert.rejects(read(db.pool,f.writer,kind,{id:r.id}),{code:'FORBIDDEN'});
  await assert.rejects(f.createStatement(data,'vs-opening-create'),{code:'FORBIDDEN'});
  await assert.rejects(command(db.pool,f.writer,'update',{data:revisedData},'vs-opening-statement-update',r.id,4),{code:'FORBIDDEN'});
 }finally{await db.close();}
});

test('supplier statement reads reject tampered immutable AP sources and statement roots',async()=>{
 const db=await setupDatabase();try{
  const f=await vendorStatementFixture(db),r=(await f.createStatement()).result.record;
  const source=(await withScope(db.owner,f.writer,c=>c.query('SELECT snapshot FROM roof_ops.payable_version WHERE id=$1',[f.billPin.billVersionId]))).rows[0].snapshot;
  await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.payable_version SET snapshot=jsonb_set(snapshot,'{data,terms}','\"tampered source\"') WHERE id=$1",[f.billPin.billVersionId]));
  await assert.rejects(read(db.pool,f.writer,'report'),{code:'VENDOR_STATEMENT_INTEGRITY'});
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.payable_version SET snapshot=$2 WHERE id=$1',[f.billPin.billVersionId,source]));
  await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.vendor_statement_record SET data=jsonb_set(data,'{title}','\"tampered root\"') WHERE id=$1",[r.id]));await assert.rejects(f.getStatement(r.id),{code:'VENDOR_STATEMENT_INTEGRITY'});
 }finally{await db.close();}
});

test('coherent restore retains pinned supplier openings, accepted and pending statements, replay and private proof bytes',async()=>{
 const db=await setupDatabase();try{
  const f=await vendorStatementFixture(db),opening=(await f.createOpening()).result.record;await f.approveOpening(opening.id);
  const data=f.statementData(),r=(await f.createStatement(data,'vs-restore-create')).result.record;await f.approveStatement(r.id);const pending=(await f.createStatement(f.statementData(f.day,{title:'Pending supplier reconciliation'}),'vs-restore-pending','reconciliation')).result.record;await command(db.pool,f.writer,'submit',{reason:'Pending independent review survives restore'},'vs-restore-submit',pending.id,1);
  const request:any={kind:'jobs',key:'vs-restore-job',payload:{branchId:f.job.branchId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'VS-REPLAY',name:'Synthetic supplier statement recovery replay',state:'draft'}};await createRecord(db.pool,f.ctx,request);
  const result=await verifyRestore({collectionCoverage:{mode:'legacy_not_checked'},context:f.writer,replayContext:f.ctx,request,replaceSyntheticSchema:true});assert.equal(result.vendorStatementMatch,true);assert.equal(result.vendorStatementRecords,2);assert.equal(result.vendorStatementVersions,5);assert.equal(result.documentsMatch,true);
  const cfg=databaseEnvironment(),url=new URL(cfg.databaseUrl);url.pathname='/roof_phase2a_restore';const restored=new Pool({connectionString:url.toString()});try{const replay=await command(restored,f.writer,'create',{kind:'statement',data},'vs-restore-create');assert.equal(replay.replayed,true);assert.equal(replay.result.record.id,r.id);const m=await vendorStatementManifest(restored,f.writer);assert.equal(m.records.length,2);assert.equal((await read(restored,f.writer,'get',{id:r.id}) as any).packet.basisSha256,r.packet.basisSha256);}finally{await restored.end();}
  const manifest=await vendorStatementManifest(db.pool,f.writer);assert.equal(manifest.versions.length,5);
  await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.document_content SET bytes=decode('74616d7065726564','hex') WHERE id=(SELECT object_id FROM roof_ops.document_version WHERE id=$1)",[f.documents[0]!.versionId]));
  await assert.rejects(vendorStatementManifest(db.pool,f.writer),(error:any)=>typeof error.code==='string'&&error.code.endsWith('_INTEGRITY'));
 }finally{await db.close();}
});
