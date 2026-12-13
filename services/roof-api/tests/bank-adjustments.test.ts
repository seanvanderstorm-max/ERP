import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {authenticateTest,tenantBId,entityBId,branchBId,branchA2Id} from './helpers/principals.js';
import {bankAdjustmentFixture} from './helpers/bank-adjustment-fixture.js';
import {shiftDay} from './helpers/vendor-statement-fixture.js';
import {createApp} from '../src/http/app.js';
import {createRecord} from '../src/commands/receipt.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';
import {bankAdjustmentCommand as command,bankAdjustmentRead as read} from '../src/bank-adjustments/service.js';
import {bankAdjustmentManifest} from '../src/bank-adjustments/manifest.js';
import {bankReviewCommand} from '../src/bank-reviews/service.js';
import {bankPreparationCommand} from '../src/bank-preparation/service.js';
import {financeCommand} from '../src/finance/service.js';
import {uploadDocument} from '../src/documents/service.js';
import {receiptScanner} from './helpers/material-receipt-fixture.js';
import {verifyRestore} from '../scripts/verify-restore.js';
import {proposalHash} from '../src/proposals/presentation.js';

process.env.ROOF_SHADOW_POSTING='synthetic_only';
process.env.ROOF_DISBURSEMENT_SHADOW_POSTING='synthetic_only';
const adjustmentError=(e:any)=>typeof e?.code==='string'&&(e.code.startsWith('BANK_ADJUSTMENT_')||e.code==='INVALID_BANK_ADJUSTMENT'||e.code==='DUPLICATE_RECORD');
const integrityError=(e:any)=>typeof e?.code==='string'&&e.code.endsWith('_INTEGRITY');
async function upstream(db:any,ctx:any){return withScope(db.pool,ctx,async c=>{
 const snapshot:any={};for(const table of ['bank_preparation_record','bank_review_record','shadow_journal','ar_shadow_journal','cash_shadow_journal','disbursement_shadow_journal'])snapshot[table]=(await c.query(`SELECT * FROM roof_ops.${table} ORDER BY id`)).rows;
 return snapshot;
});}
/** Owner-only scratch corruption keeps root/version/receipt hashes coherent. */
async function coherentLatest(db:any,ctx:any,id:string,change:(snapshot:any)=>void,verify:()=>Promise<void>){
 const version=(await withScope(db.owner,ctx,c=>c.query('SELECT * FROM roof_ops.bank_adjustment_version WHERE record_id=$1 ORDER BY number DESC LIMIT 1',[id]))).rows[0],original=version.snapshot,altered=JSON.parse(JSON.stringify(original));change(altered);
 const {basisSha256:_basis,...basis}=altered.packet;altered.packet.basisSha256=proposalHash(basis);
 const receipt=(await withScope(db.owner,ctx,c=>c.query("SELECT * FROM roof_ops.bank_adjustment_command WHERE response->>'versionId'=$1",[version.id]))).rows[0];
 async function persist(snapshot:any,hash:string,response:any){await withScope(db.owner,ctx,async c=>{await c.query('UPDATE roof_ops.bank_adjustment_record SET data=$2,packet=$3,prepared_by=$4 WHERE id=$1',[id,snapshot.data,snapshot.packet,snapshot.preparedBy]);await c.query('UPDATE roof_ops.bank_adjustment_version SET snapshot=$2,snapshot_sha256=$3 WHERE id=$1',[version.id,snapshot,hash]);await c.query('UPDATE roof_ops.bank_adjustment_command SET response=$3 WHERE subject=$1 AND key=$2',[receipt.subject,receipt.key,response]);});}
 await persist(altered,proposalHash(altered),{...receipt.response,record:altered});
 try{await verify();}finally{await persist(original,version.snapshot_sha256,receipt.response);}
}

// Reproduce a transfer made before the current guard existed; never use this in application code.
async function legacyBranchTransfer(db:any,ctx:any,id:string,revision:number,branchId:string){
 const result=await withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.job SET branch_id=$1,revision=revision+1,updated_at=clock_timestamp() WHERE tenant_id=$2 AND entity_id=$3 AND id=$4 AND revision=$5 RETURNING id',[branchId,ctx.tenantId,ctx.entityId,id,revision]));
 assert.equal(result.rowCount,1);
}

test('bank adjustment routes reject anonymous requests before database use',async()=>{
 const pool=new Pool(),app=createApp({pool,authenticate:authenticateTest});
 try{for(const suffix of ['','/sources','/10000000-0000-4000-8000-000000000099','/10000000-0000-4000-8000-000000000099/versions','/10000000-0000-4000-8000-000000000099/export','/10000000-0000-4000-8000-000000000099/handoff'])assert.equal((await app.inject('/v1/bank-adjustments'+suffix)).statusCode,401);}finally{await app.close();await pool.end();}
});

test('typed fee, refund, interest and clearing proposals derive exact rows, independently accept, and never mutate source books',async()=>{
 const db=await setupDatabase(),parallel=new Pool({connectionString:databaseEnvironment().databaseUrl,max:2});try{
  const f:any=await bankAdjustmentFixture(db),before=await upstream(db,f.writer),feeData=f.adjustmentData(f.reviewPin,f.feeItem.key,{reference:'ADJ-FEE-125'});
  await assert.rejects(f.createAdjustment('adjustment',{...feeData,amountCents:'999'},'adj-caller-amount'),{code:'INVALID_ESTIMATE'});
  const first=await f.createAdjustment('adjustment',feeData,'adj-create-once'),fee=first.result.record;
  const replay=await f.createAdjustment('adjustment',feeData,'adj-create-once');assert.equal(replay.replayed,true);assert.equal(replay.result.versionId,first.result.versionId);
  await assert.rejects(f.createAdjustment('adjustment',{...feeData,title:'Changed title'},'adj-create-once'),{code:'IDEMPOTENCY_CONFLICT'});
  assert.deepEqual(fee.packet.calculation.rows,[{accountCode:'1000-BANK',component:'bank',debitCents:'0',creditCents:'125'},{accountCode:'6100-BANK-FEES',component:'offset',debitCents:'125',creditCents:'0'}]);
  assert.equal(fee.packet.calculation.debitCents,'125');assert.equal(fee.packet.calculation.creditCents,'125');
  await assert.rejects(command(db.pool,f.writer,'update',{data:{...feeData,itemKey:f.interestItem.key}},'adj-identity',fee.id,1),{code:'BANK_ADJUSTMENT_IDENTITY'});
  const interestData=f.adjustmentData(f.reviewPin,f.interestItem.key,{treatmentCode:'INTEREST',reference:'ADJ-INTEREST-250'}),race=await Promise.allSettled([command(parallel,f.writer,'create',{kind:'adjustment',data:interestData},'adj-race-a'),command(parallel,f.reviewer,'create',{kind:'adjustment',data:interestData},'adj-race-b')]);
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1);assert.ok(adjustmentError((race.find(r=>r.status==='rejected') as PromiseRejectedResult).reason));
  const interest=(race.find(r=>r.status==='fulfilled') as PromiseFulfilledResult<any>).value.result.record;
  assert.deepEqual(interest.packet.calculation.rows,[{accountCode:'1000-BANK',component:'bank',debitCents:'250',creditCents:'0'},{accountCode:'7100-INTEREST',component:'offset',debitCents:'0',creditCents:'250'}]);
  for(const [externalId,treatment,amount,offset] of [['ADJ-FEE-REFUND','FEE-REFUND','75','6100-BANK-FEES'],['ADJ-INTEREST-CHARGE','INTEREST-CHARGE','-30','6100-BANK-FEES'],['ADJ-CORRECTION','CORRECTION-IN','500','1190-BANK-CLEARING']]){
   const item=f.items.find((i:any)=>i.externalId===externalId),r=(await f.createAdjustment('adjustment',f.adjustmentData(f.reviewPin,item.key,{treatmentCode:treatment}),externalId)).result.record;
   assert.equal(r.packet.calculation.bankMovementCents,amount);assert.equal(r.packet.calculation.rows[1].accountCode,offset);assert.equal(r.packet.calculation.debitCents,r.packet.calculation.creditCents);assert.equal(r.packet.calculation.stage,'proposed_unposted');
  }
  await assert.rejects(read(db.pool,f.writer,'handoff',{id:fee.id}),{code:'BANK_ADJUSTMENT_NOT_ACCEPTED'});
  const referenceUpdate=await command(db.pool,f.writer,'update',{data:{...feeData,reference:'ADJ-FEE-REVIEWED-125'}},'adj-reference-basis',fee.id,1);assert.notEqual(referenceUpdate.result.record.packet.basisSha256,fee.packet.basisSha256);assert.equal(referenceUpdate.result.record.packet.reference,'ADJ-FEE-REVIEWED-125');assert.equal(referenceUpdate.result.record.packet.accountingDate,f.day);
  await command(db.pool,f.writer,'submit',{reason:'Exact fee preparation ready'},'adj-fee-submit',fee.id,referenceUpdate.result.record.revision);let current=await f.getAdjustment(fee.id);
  await assert.rejects(command(db.pool,f.writer,'accept',{reason:'Self acceptance',sha256:current.sha256},'adj-self',fee.id,current.revision),{code:'SEPARATE_REVIEWER_REQUIRED'});
  await assert.rejects(command(db.pool,f.reviewer,'accept',{reason:'Wrong hash',sha256:'0'.repeat(64)},'adj-wrong-hash',fee.id,current.revision),{code:'PREVIEW_CONFLICT'});
  const accept={reason:'Independent exact proposed-only bank fee review',sha256:current.sha256},accepted=await command(db.pool,f.reviewer,'accept',accept,'adj-accept-once',fee.id,current.revision),again=await command(db.pool,f.reviewer,'accept',accept,'adj-accept-once',fee.id,current.revision);
  assert.equal(again.replayed,true);assert.equal(again.result.versionId,accepted.result.versionId);
  const handoff:any=await read(db.pool,f.writer,'handoff',{id:fee.id}),audit:any=await read(db.pool,f.writer,'export',{id:fee.id});
  assert.equal(handoff.status,'proposed_unposted');assert.equal(handoff.auditOnly,false);assert.equal(handoff.acceptance.acceptedVersionId,accepted.result.versionId);assert.equal(handoff.acceptance.acceptedSha256,(await f.getAdjustment(fee.id)).sha256);assert.deepEqual(handoff.rows,fee.packet.calculation.rows);assert.equal(handoff.totals.debitCents,'125');
  assert.equal(audit.auditOnly,true);assert.equal(audit.currentAccountingHandoff,false);assert.equal(audit.preparation.preparationReviewed,true);
  for(const exported of [audit,handoff]){assert.equal(exported.productionPosting,false);assert.equal(exported.bankClearanceVerified,false);assert.equal(exported.externallyReconciled,false);assert.equal(exported.externalRelease,false);assert.equal(exported.manualReviewRequired,true);assert.equal(exported.quickBooksImportFormatVerified,false);}
  const sources:any=await read(db.pool,f.writer,'sources');assert.equal(sources.reviews.length,1);assert.equal(sources.finance.length,3);assert.equal(sources.bankPolicies.length,1);assert.ok(sources.reviews.every((r:any)=>r.sha256&&r.effectiveVersionId));assert.ok(sources.finance.every((r:any)=>r.sha256&&r.effectiveVersionId));
  // Pending corrections reserve both old accepted and new proposed references.
  const spare=sources.records.find((x:any)=>x.kind==='adjustment'&&x.data.treatmentCode==='CORRECTION-IN');await command(db.pool,f.writer,'void',{reason:'Withdraw the unaccepted clearing proposal to reuse its origin under another reference'},'adj-reference-spare-void',spare.id,spare.revision);
  current=await f.getAdjustment(fee.id);await command(db.pool,f.writer,'revise',{reason:'Explicitly correct the internal proposed reference'},'adj-reference-revise',fee.id,current.revision);current=await f.getAdjustment(fee.id);
  const changed=await command(db.pool,f.writer,'update',{data:{...current.data,reference:'ADJ-FEE-CORRECTED-125'}},'adj-reference-correction',fee.id,current.revision);assert.notEqual(changed.result.record.packet.basisSha256,current.packet.basisSha256);
  const reuse=f.adjustmentData(f.reviewPin,spare.data.itemKey,{treatmentCode:'CORRECTION-IN',reference:'ADJ-FEE-REVIEWED-125'});await assert.rejects(f.createAdjustment('adjustment',reuse,'adj-reference-reuse'),adjustmentError);
  await f.approveAdjustment(fee.id,changed.result.record.revision,'adj-reference-corrected');const reused=await f.createAdjustment('adjustment',reuse,'adj-reference-reuse');assert.equal(reused.replayed,false);assert.equal(reused.result.record.data.reference,'ADJ-FEE-REVIEWED-125');
  await assert.rejects(f.createAdjustment('policy',f.adjustmentPolicyData(),'adj-duplicate-policy'),adjustmentError);
  await assert.rejects(withScope(db.pool,f.writer,c=>c.query("UPDATE roof_ops.bank_adjustment_version SET reason='forbidden' WHERE record_id=$1",[fee.id])),{code:'42501'});
  assert.equal((await withScope(db.pool,{...f.writer,tenantId:tenantBId,entityId:entityBId,branchIds:[branchBId]},c=>c.query('SELECT * FROM roof_ops.bank_adjustment_record'))).rowCount,0);
  await assert.rejects(read(db.pool,{...f.writer,branchIds:[]},'list'),{code:'FINANCE_ENTITY_SCOPE'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'bank-adjustments:export') WHERE id=$1",[f.writer.subject]);await assert.rejects(read(db.pool,f.writer,'handoff',{id:fee.id}),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(array_remove(grants,'bank-adjustments:read'),'bank-adjustments:export') WHERE id=$1",[f.writer.subject]);await assert.rejects(f.createAdjustment('adjustment',feeData,'adj-create-once'),{code:'FORBIDDEN'});
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'bank-adjustments:read') WHERE id=$1",[f.writer.subject]);
  assert.deepEqual(await upstream(db,f.writer),before);await bankAdjustmentManifest(db.pool,f.writer);
 }finally{await parallel.end();await db.close();}
});

test('handoff blocks pending finance or source corrections while accepted audit exports stay frozen, and finance discard restores effective pins',async()=>{
 const db=await setupDatabase();try{
  const f:any=await bankAdjustmentFixture(db),r=(await f.createAdjustment('adjustment',f.adjustmentData(f.reviewPin,f.feeItem.key),'adj-effective-create')).result.record;await f.approveAdjustment(r.id);
  const frozen=await read(db.pool,f.writer,'export',{id:r.id}),handoff=await read(db.pool,f.writer,'handoff',{id:r.id}),chart=await f.getFinance(f.foundation.chart.id);
  await financeCommand(db.pool,f.writer,'revise',{reason:'Pending controller chart correction'},'adj-finance-pending',chart.id,chart.revision);
  await assert.rejects(read(db.pool,f.writer,'handoff',{id:r.id}),{code:'BANK_ADJUSTMENT_HANDOFF_STALE'});assert.deepEqual(await read(db.pool,f.writer,'export',{id:r.id}),frozen);
  await financeCommand(db.pool,f.writer,'discard',{reason:'Discard proposed chart changes and retain accepted basis'},'adj-finance-discard',chart.id,chart.revision+1);
  const sources:any=await read(db.pool,f.writer,'sources'),restored=sources.finance.find((x:any)=>x.id===chart.id);assert.equal(restored.effectiveVersionId,f.chartVersionId);assert.notEqual(restored.revision,chart.revision);
  assert.deepEqual(await read(db.pool,f.writer,'handoff',{id:r.id}),handoff);await bankAdjustmentManifest(db.pool,f.writer);
  const review=await f.getReview(f.review.id);await bankReviewCommand(db.pool,f.writer,'revise',{reason:'Pending source classification correction'},'adj-review-pending',review.id,review.revision);
  await assert.rejects(read(db.pool,f.writer,'handoff',{id:r.id}),{code:'BANK_ADJUSTMENT_HANDOFF_STALE'});assert.deepEqual(await read(db.pool,f.writer,'export',{id:r.id}),frozen);await bankAdjustmentManifest(db.pool,f.writer);
  const proposal=await f.getAdjustment(r.id);await command(db.pool,f.writer,'revise',{reason:'Prepare an explicit proposal correction while retaining the accepted audit basis'},'adj-own-pending',proposal.id,proposal.revision);
  await assert.rejects(read(db.pool,f.writer,'handoff',{id:r.id}),{code:'BANK_ADJUSTMENT_NOT_ACCEPTED'});const pendingAudit:any=await read(db.pool,f.writer,'export',{id:r.id});assert.deepEqual(pendingAudit.preparation,(frozen as any).preparation);assert.equal(pendingAudit.auditOnly,true);assert.equal(pendingAudit.record.state,'draft');assert.equal(pendingAudit.versions.length,(frozen as any).versions.length+1);
 }finally{await db.close();}
});

test('a historically reviewed source retains older chart and bank-policy versions while the adjustment uses current typed authority',async()=>{
 const db=await setupDatabase();try{
  const f:any=await bankAdjustmentFixture(db,{historicalReview:true});
  assert.notEqual(f.review.packet.chart.versionId,f.chartVersionId);assert.notEqual(f.review.packet.policy.versionId,f.policyPin.versionId);
  const proposal=(await f.createAdjustment('adjustment',f.adjustmentData(f.reviewPin,f.feeItem.key),'adj-historical-chart-create')).result.record;
  assert.equal(proposal.packet.chart.versionId,f.chartVersionId);assert.equal(proposal.packet.bankPolicy.versionId,f.policyPin.versionId);assert.equal(proposal.packet.review.snapshot.packet.chart.versionId,f.review.packet.chart.versionId);
  await f.approveAdjustment(proposal.id);const handoff:any=await read(db.pool,f.writer,'handoff',{id:proposal.id});assert.equal(handoff.rows[1].accountCode,'6100-BANK-FEES');assert.equal(handoff.source.originImport.snapshot.packet.chart.versionId,f.review.packet.chart.versionId);await bankAdjustmentManifest(db.pool,f.writer);
 }finally{await db.close();}
});

test('a carried canonical bank origin remains globally reserved and a nonvoid successor blocks old-leaf handoff',async t=>{
 const db=await setupDatabase();try{
  const f:any=await bankAdjustmentFixture(db,{seed:false}),yesterday=shiftDay(f.day,-1);
  if(yesterday.slice(0,7)!==f.day.slice(0,7)){t.skip('Retrospective carried-item fixture requires a prior day in the declared open month');return;}
  const first=await f.prepareAdjustmentReview({day:yesterday,rows:[{externalId:'ADJ-CARRY-FEE',amountCents:'-125',classification:'bank_fee'}]},'adj-carry-first'),item=first.items[0];
  const proposal=(await f.createAdjustment('adjustment',f.adjustmentData(first.reviewPin,item.key,{accountingDate:yesterday}),'adj-carry-proposal')).result.record;await f.approveAdjustment(proposal.id);
  const audit=await read(db.pool,f.writer,'export',{id:proposal.id});
  const next=await f.preparePeriod({rows:[{externalId:'ADJ-CARRY-INTEREST',amountCents:'250'}],bankOpeningCents:'9875',bankClosingCents:'10125',bookOpeningCents:'10000'},'adj-carry-next'),data=f.reviewData(next.reconciliationPin,{previousReviewId:first.review.id,previousReviewVersionId:first.reviewPin.versionId,openingDeclaration:''}),successor=(await f.createReview(data,'adj-carry-successor')).result.record;
  await assert.rejects(read(db.pool,f.writer,'handoff',{id:proposal.id}),{code:'BANK_ADJUSTMENT_HANDOFF_STALE'});assert.deepEqual(await read(db.pool,f.writer,'export',{id:proposal.id}),audit);
  assert.equal((await read(db.pool,f.writer,'sources') as any).reviews.length,0);
  const dispositions=successor.packet.calculation.closingOutstanding.map((i:any)=>({itemKey:i.key,classification:i.key===item.key?'bank_fee':'interest',reason:'Explicit carried source treatment review',followUpOn:f.day}));
  await bankReviewCommand(db.pool,f.writer,'update',{data:{...data,dispositions}},'adj-carry-classify',successor.id,1);const acceptance=await f.approveReview(successor.id,2,'adj-carry-successor'),newPin={id:successor.id,versionId:acceptance.result.versionId};
  await assert.rejects(f.createAdjustment('adjustment',f.adjustmentData(newPin,item.key),'adj-carry-duplicate'),adjustmentError);
  let current=await f.getAdjustment(proposal.id);await command(db.pool,f.writer,'revise',{reason:'Explicitly repin the same carried canonical origin'},'adj-carry-revise',proposal.id,current.revision);current=await f.getAdjustment(proposal.id);
  await command(db.pool,f.writer,'update',{data:{...current.data,reviewId:newPin.id,reviewVersionId:newPin.versionId,accountingDate:f.day}},'adj-carry-repin',proposal.id,current.revision);current=await f.getAdjustment(proposal.id);await f.approveAdjustment(proposal.id,current.revision,'adj-carried-refresh');assert.equal((await read(db.pool,f.writer,'handoff',{id:proposal.id}) as any).rows[0].creditCents,'125');await bankAdjustmentManifest(db.pool,f.writer);
 }finally{await db.close();}
});

test('nested historical private proof branches remain required after a source evidence job moves',async()=>{
 const db=await setupDatabase();try{
  const f:any=await bankAdjustmentFixture(db,{seed:false}),evidenceJob=(await createRecord(db.pool,f.writer,{kind:'jobs',key:'adj-historical-job',payload:{branchId:branchA2Id,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'ADJ-HISTORICAL-PROOF',name:'Synthetic branch-specific bank adjustment proof'}})).result.record;
  const file=(await uploadDocument(db.pool,f.writer,{jobId:evidenceJob.id,key:'adj-historical-proof',filename:'private-bank-proof.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n')},{scanner:receiptScanner})).result,proof={jobId:evidenceJob.id,documentId:file.document.id,versionId:file.version.id};
  const period=await f.preparePeriod({rows:[{externalId:'ADJ-HISTORICAL-FEE',amountCents:'-125'}],bankOpeningCents:'10000',bankClosingCents:'9875',bookOpeningCents:'10000'},'adj-historical');
  const source=await f.getBank(period.reconciliation.id);await bankPreparationCommand(db.pool,f.writer,'revise',{reason:'Pin branch-specific source evidence'},'adj-historical-source-revise',source.id,source.revision);await bankPreparationCommand(db.pool,f.writer,'update',{data:{...source.data,documents:[proof]}},'adj-historical-source-update',source.id,source.revision+1);const sourceAcceptance=await f.approveBank(source.id,source.revision+2,'adj-historical-source');
  await legacyBranchTransfer(db,f.writer,evidenceJob.id,1,f.job.branchId);
  const review=(await f.createReview(f.reviewData({id:source.id,versionId:sourceAcceptance.result.versionId}),'adj-historical-review')).result.record;await bankReviewCommand(db.pool,f.writer,'update',{data:{...review.data,dispositions:f.dispositionsFor(review,f.day,'bank_fee')}},'adj-historical-classify',review.id,1);const accepted=await f.approveReview(review.id,2,'adj-historical-review'),data=f.adjustmentData({id:review.id,versionId:accepted.result.versionId},review.packet.calculation.closingOutstanding[0].key),first=await f.createAdjustment('adjustment',data,'adj-historical-create'),proposal=first.result.record;
  await f.approveAdjustment(proposal.id);const frozen=await read(db.pool,f.writer,'export',{id:proposal.id});
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchA2Id]));await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=array_remove(branch_ids,$2::uuid) WHERE id=$1',[f.writer.subject,branchA2Id]);
  try{
   for(const kind of ['list','sources','get','versions','export','handoff'] as const)await assert.rejects(read(db.pool,f.writer,kind,{id:proposal.id}),{code:'FORBIDDEN'});
   await assert.rejects(f.createAdjustment('adjustment',data,'adj-historical-create'),{code:'FORBIDDEN'});
  }finally{await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[f.writer.subject,f.writer.branchIds]);}
  assert.deepEqual(await read(db.pool,f.writer,'export',{id:proposal.id}),frozen);
 }finally{await db.close();}
});

test('adjustment command history is atomic and recovery verifies source bytes and scanner verdicts',async()=>{
 const db=await setupDatabase();try{
  const f:any=await bankAdjustmentFixture(db),r=(await f.createAdjustment('adjustment',f.adjustmentData(f.reviewPin,f.feeItem.key),'adj-atomic-create')).result.record,baseline=await bankAdjustmentManifest(db.pool,f.writer),data={...r.data,title:'Atomic exact proposed fee correction'};
  await db.owner.query("CREATE FUNCTION roof_ops.reject_bank_adjustment_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic bank adjustment history failure'; END $$");await db.owner.query('CREATE TRIGGER reject_bank_adjustment_history BEFORE INSERT ON roof_ops.bank_adjustment_version FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_bank_adjustment_history()');
  try{await assert.rejects(command(db.pool,f.writer,'update',{data},'adj-atomic-retry',r.id,1),{code:'SERVICE_UNAVAILABLE'});assert.deepEqual(await bankAdjustmentManifest(db.pool,f.writer),baseline);}finally{await db.owner.query('DROP TRIGGER reject_bank_adjustment_history ON roof_ops.bank_adjustment_version');await db.owner.query('DROP FUNCTION roof_ops.reject_bank_adjustment_history()');}
  const updated=await command(db.pool,f.writer,'update',{data},'adj-atomic-retry',r.id,1);assert.equal(updated.replayed,false);const noOp=await command(db.pool,f.reviewer,'update',{data:updated.result.record.data},'adj-noop-preparer',r.id,updated.result.record.revision);assert.equal(noOp.result.record.preparedBy,f.writer.subject);
  const request:any={kind:'jobs',key:'adj-restore-job',payload:{branchId:f.job.branchId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'ADJUSTMENT-REPLAY',name:'Synthetic bank adjustment recovery replay',state:'draft'}};await createRecord(db.pool,f.ctx,request);
  const restored:any=await verifyRestore({collectionCoverage:{mode:'legacy_not_checked'},context:f.writer,replayContext:f.ctx,request,replaceSyntheticSchema:true});assert.equal(restored.bankAdjustmentMatch,true);assert.equal(restored.bankAdjustmentRecords,2);assert.equal(restored.documentsMatch,true);
  const saved=await bankAdjustmentManifest(db.pool,f.writer),source=f.period.source;
  await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.document_content SET bytes=decode('74616d7065726564','hex') WHERE id=(SELECT object_id FROM roof_ops.document_version WHERE id=$1)",[source.ref.versionId]));
  try{await assert.rejects(bankAdjustmentManifest(db.pool,f.writer),integrityError);}finally{await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.document_content SET bytes=$2 WHERE id=(SELECT object_id FROM roof_ops.document_version WHERE id=$1)',[source.ref.versionId,source.bytes]));}
  assert.deepEqual(await bankAdjustmentManifest(db.pool,f.writer),saved);
  await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.document_version SET scan_engine='tampered-adjustment-verdict' WHERE id=$1",[source.ref.versionId]));
  try{await assert.rejects(bankAdjustmentManifest(db.pool,f.writer),integrityError);}finally{await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.document_version SET scan_engine=$2 WHERE id=$1',[source.ref.versionId,source.file.version.scanEngine]));}
  assert.deepEqual(await bankAdjustmentManifest(db.pool,f.writer),saved);
  // Rehash a deliberately wrong but balanced proposal across root, immutable version
  // and command response: recovery must derive the original amount, not trust hashes.
  await coherentLatest(db,f.writer,r.id,altered=>{const magnitude=(BigInt(altered.packet.calculation.debitCents)+1n).toString();altered.packet.calculation.debitCents=magnitude;altered.packet.calculation.creditCents=magnitude;for(const row of altered.packet.calculation.rows){if(row.debitCents!=='0')row.debitCents=magnitude;if(row.creditCents!=='0')row.creditCents=magnitude;}},async()=>{await assert.rejects(bankAdjustmentManifest(db.pool,f.writer),integrityError);});
  assert.deepEqual(await bankAdjustmentManifest(db.pool,f.writer),saved);
  const interest=(await f.createAdjustment('adjustment',f.adjustmentData(f.reviewPin,f.interestItem.key,{treatmentCode:'INTEREST',reference:'ADJ-COHERENT-REFERENCE'}),'adj-coherent-reference')).result.record,reservationBaseline=await bankAdjustmentManifest(db.pool,f.writer);
  await coherentLatest(db,f.writer,r.id,altered=>{altered.data.reference=interest.data.reference;altered.packet.reference=interest.data.reference;altered.preparedBy=f.reviewer.subject;},async()=>{await assert.rejects(bankAdjustmentManifest(db.pool,f.writer),(e:any)=>integrityError(e)&&/reservation/.test(e.message));});
  assert.deepEqual(await bankAdjustmentManifest(db.pool,f.writer),reservationBaseline);
 }finally{await db.close();}
});
