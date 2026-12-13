import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {bankAdjustmentFixture} from './helpers/bank-adjustment-fixture.js';
import {bankReviewFixture} from './helpers/bank-review-fixture.js';
import {shiftDay} from './helpers/vendor-statement-fixture.js';
import {withScope} from '../src/db/scope.js';
import {bankAdjustmentShadowCommand as shadow,bankAdjustmentShadowRead as shadowRead} from '../src/bank-adjustment-shadow/service.js';
import {bankAdjustmentShadowManifest,scopedBankAdjustmentShadowManifest} from '../src/bank-adjustment-shadow/manifest.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {bankAdjustmentCommand} from '../src/bank-adjustments/service.js';
import {bankPreparationCommand} from '../src/bank-preparation/service.js';
import {bankPreparationRead} from '../src/bank-preparation/service.js';
import {scopedBankPreparationManifest} from '../src/bank-preparation/manifest.js';
import {createRecord} from '../src/commands/receipt.js';
import {verifyRestore} from '../scripts/verify-restore.js';
import {bankReviewCommand,bankReviewRead} from '../src/bank-reviews/service.js';
import {reviewBookRows} from '../src/bank-reviews/packet.js';
import {uploadDocument} from '../src/documents/service.js';
import {receiptPng,receiptScanner} from './helpers/material-receipt-fixture.js';
import {branchA2Id} from './helpers/principals.js';

/** Real source evidence, independent reviews and journal posting; never touch the preview database. */
async function setup(f:any,first:any,day:string,key:string){
 const source=(await f.createAdjustment('adjustment',f.adjustmentData(first.reviewPin,first.items[0].key,{accountingDate:first.period.day,reference:key+'-SOURCE'}),key+'-source')).result.record;
 const accepted=await f.approveAdjustment(source.id,source.revision,key+'-source');
 const make=(kind:string,data:any,suffix:string)=>shadow(f.db.pool,f.writer,'create',{kind,data},key+suffix);
 const get=(id:string)=>shadowRead(f.db.pool,f.writer,'get',{id}) as Promise<any>;
 async function approve(id:string,suffix:string){let r=await get(id);await shadow(f.db.pool,f.writer,'submit',{reason:'Synthetic source is ready for independent review'},key+suffix+'-submit',id,r.revision);r=await get(id);return shadow(f.db.pool,f.reviewer,'accept',{reason:'Independent review of exact synthetic source',sha256:r.sha256},key+suffix+'-accept',id,r.revision);}
 async function post(id:string,suffix:string){await approve(id,suffix);const r=await get(id);return shadow(f.db.pool,f.writer,'post',{reason:'Record synthetic-only accounting observation',sha256:r.sha256},key+suffix+'-post',id,r.revision);}
 const policy=(await make('policy',{title:'Synthetic bank adjustment authority',documents:f.documents,profileId:f.foundation.profile.id,profileVersionId:f.foundation.profile.versionId,chartId:f.foundation.chart.id,chartVersionId:f.foundation.chart.versionId,periodId:f.foundation.period.id,periodVersionId:f.foundation.period.versionId,purpose:'synthetic_bank_adjustment_shadow',enabled:true,authority:'Independent test authority for the synthetic bank adjustment ledger'},'-policy')).result.record;
 const pa=await approve(policy.id,'-policy'),data={title:'Source-derived synthetic fee',documents:f.documents,policyId:policy.id,policyVersionId:pa.result.versionId,adjustmentId:source.id,adjustmentVersionId:accepted.result.versionId,targetJournalId:null,accountingDate:day};
 return {source,accepted,policy,make,get,approve,post,data};
}

// Reproduce a transfer made before the current guard existed; never use this in application code.
async function legacyBranchTransfer(db:any,ctx:any,id:string,revision:number,branchId:string){
 const result=await withScope(db.owner,ctx,c=>c.query('UPDATE roof_ops.job SET branch_id=$1,revision=revision+1,updated_at=clock_timestamp() WHERE tenant_id=$2 AND entity_id=$3 AND id=$4 AND revision=$5 RETURNING id',[branchId,ctx.tenantId,ctx.entityId,id,revision]));
 assert.equal(result.rowCount,1);
}

test('carried fee, synthetic entry, reversal and replacement compare once and preserve historical review',async t=>{
 const db=await setupDatabase();try{
  process.env.ROOF_BANK_ADJUSTMENT_SHADOW_POSTING='synthetic_only';const f:any=await bankAdjustmentFixture(db,{seed:false});f.db=db;
  const yesterday=shiftDay(f.day,-1);if(yesterday.slice(0,7)!==f.day.slice(0,7)){t.skip('Requires two consecutive days in the synthetic open period');return;}
  const first=await f.prepareAdjustmentReview({day:yesterday,rows:[{externalId:'H-CARRIED-FEE',amountCents:'-125',classification:'bank_fee'}]},'comparison-first');
  const auditBefore=await bankReviewRead(db.pool,f.writer,'export',{id:first.review.id}),x=await setup(f,first,f.day,'comparison');
  assert.equal(x.policy.packet.bankReviewIntegrated,false);
  const evidenceJob=(await createRecord(db.pool,f.writer,{kind:'jobs',key:'comparison-private-job',payload:{branchId:branchA2Id,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'COMPARISON-PRIVATE',name:'Synthetic original-branch evidence'}})).result.record;
  const upload=(await uploadDocument(db.pool,f.writer,{jobId:evidenceJob.id,key:'comparison-private-proof',filename:'private-proof.png',mediaType:'image/png',bytes:receiptPng},{scanner:receiptScanner})).result,proof={jobId:evidenceJob.id,documentId:upload.document.id,versionId:upload.version.id};
  x.data.documents=[...f.documents,proof];
  const entry=(await x.make('entry',x.data,'-entry')).result.record;assert.equal(entry.packet.bankReviewIntegrated,true);
  // Model a coherent retained P6G draft with the original false integration flag.
  // All edits are rolled back before exercising the live P6H request.
  await withScope(db.owner,f.writer,async c=>{await c.query('SAVEPOINT legacy_shadow_basis');try{
   const v=(await c.query('SELECT * FROM roof_ops.bank_adjustment_shadow_version WHERE record_id=$1 AND number=1',[entry.id])).rows[0],snapshot=structuredClone(v.snapshot);
   snapshot.packet.bankReviewIntegrated=false;delete snapshot.packet.freshnessBookMode;const {basisSha256:_old,...basis}=snapshot.packet;snapshot.packet.basisSha256=proposalHash(basis);
   await c.query('UPDATE roof_ops.bank_adjustment_shadow_record SET packet=$2 WHERE id=$1',[entry.id,snapshot.packet]);
   await c.query('UPDATE roof_ops.bank_adjustment_shadow_version SET snapshot=$2,snapshot_sha256=$3 WHERE id=$1',[v.id,snapshot,proposalHash(snapshot)]);
   await c.query("UPDATE roof_ops.bank_adjustment_shadow_command SET response=jsonb_set(response,'{record}',$2::jsonb,false) WHERE response->>'versionId'=$1",[v.id,JSON.stringify(snapshot)]);
   const legacy=await scopedBankAdjustmentShadowManifest(c,f.writer);assert.equal(legacy.versions.find((r:any)=>r.record_id===entry.id)?.snapshot.packet.bankReviewIntegrated,false);
  }finally{await c.query('ROLLBACK TO SAVEPOINT legacy_shadow_basis');await c.query('RELEASE SAVEPOINT legacy_shadow_basis');}});
  const posted=await x.post(entry.id,'-entry');
  const afterEntry=(await withScope(db.pool,f.writer,c=>c.query('SELECT clock_timestamp()::text AS at'))).rows[0].at;
  const rowsAtEntry=await withScope(db.pool,f.writer,c=>reviewBookRows(c,entry.packet.bankAccountCode,f.foundation.profile.id,f.day,undefined,'cash-payment-adjustment-v1'));
  const firstRow=rowsAtEntry.find((r:any)=>r.ledger==='adjustment'&&r.journalId===posted.result.journalId);assert.equal(firstRow?.amountCents,'-125');assert.equal(firstRow.eligible,true);
  assert.equal((await withScope(db.pool,f.writer,c=>reviewBookRows(c,entry.packet.bankAccountCode,f.foundation.profile.id,yesterday,undefined,'cash-payment-adjustment-v1'))).some((r:any)=>r.ledger==='adjustment'),false);
  const next=await f.preparePeriod({rows:[{externalId:'H-NEXT-INTEREST',amountCents:'250'}],bankOpeningCents:'9875',bankClosingCents:'10125',bookOpeningCents:'10000'},'comparison-next');
  assert.equal(next.reconciliation.packet.comparison.totals.bookMovementCents,'-125');
  // Simulate an attacker coherently omitting the original branch from both the
  // compact journal proof and refreshed proof list, then restore all rows.
  await withScope(db.owner,f.writer,async c=>{await c.query('SAVEPOINT omitted_origin_branch');try{
   const v=(await c.query('SELECT * FROM roof_ops.bank_preparation_version WHERE record_id=$1 ORDER BY number DESC LIMIT 1',[next.reconciliation.id])).rows[0],s=structuredClone(v.snapshot);let removed=0;
   s.packet.sourceProofs=s.packet.sourceProofs.filter((d:any)=>d.versionId!==proof.versionId);
   const todo:any[]=[s.packet];while(todo.length){const value=todo.pop();if(!value||typeof value!=='object')continue;if(value.journalEvidence?.packet?.documents){const docs=value.journalEvidence.packet.documents;value.journalEvidence.packet.documents=docs.filter((d:any)=>!(d.versionId===proof.versionId&&d.branchId===branchA2Id));removed+=docs.length-value.journalEvidence.packet.documents.length;}for(const child of Object.values(value))if(child&&typeof child==='object')todo.push(child);}
   assert.ok(removed>0);const {basisSha256:_old,...basis}=s.packet;s.packet.basisSha256=proposalHash(basis);
   await c.query('UPDATE roof_ops.bank_preparation_record SET packet=$2 WHERE id=$1',[next.reconciliation.id,s.packet]);await c.query('UPDATE roof_ops.bank_preparation_version SET snapshot=$2,snapshot_sha256=$3 WHERE id=$1',[v.id,s,proposalHash(s)]);
   await c.query("UPDATE roof_ops.bank_preparation_command SET response=jsonb_set(response,'{record}',$2::jsonb,false) WHERE response->>'versionId'=$1",[v.id,JSON.stringify(s)]);
   await assert.rejects(scopedBankPreparationManifest(c,f.writer),(e:any)=>e.code==='BANK_PREPARATION_INTEGRITY'&&/comparison/.test(e.message));
  }finally{await c.query('ROLLBACK TO SAVEPOINT omitted_origin_branch');await c.query('RELEASE SAVEPOINT omitted_origin_branch');}});
  const reservedData=f.reviewData(next.reconciliationPin,{previousReviewId:first.review.id,previousReviewVersionId:first.reviewPin.versionId,openingDeclaration:'',matches:[{bankKey:first.items[0].key,bookKey:'book:adjustment:'+posted.result.journalId}]});
  const reserved=(await f.createReview(reservedData,'comparison-reserved-draft')).result.record;
  const reversalData={...x.data,title:'Linked synthetic reversal',adjustmentId:null,adjustmentVersionId:null,targetJournalId:posted.result.journalId};
  await assert.rejects(x.make('reversal',reversalData,'-reverse-reserved'),{code:'BANK_ADJUSTMENT_SHADOW_DEPENDENCY'});
  await bankReviewCommand(db.pool,f.writer,'void',{reason:'Remove the unaccepted matching proposal before reversing the synthetic journal'},'comparison-reservation-void',reserved.id,reserved.revision);
  const reverse=(await x.make('reversal',reversalData,'-reverse')).result.record,reversePost=await x.post(reverse.id,'-reverse');
  let correction=await f.getAdjustment(x.source.id);await bankAdjustmentCommand(db.pool,f.writer,'revise',{reason:'Correct source reference'},'comparison-source-revise',x.source.id,correction.revision);correction=await f.getAdjustment(x.source.id);
  await bankAdjustmentCommand(db.pool,f.writer,'update',{data:{...correction.data,reference:'COMPARISON-CORRECTED'}},'comparison-source-update',x.source.id,correction.revision);correction=await f.getAdjustment(x.source.id);const corrected=await f.approveAdjustment(x.source.id,correction.revision,'comparison-corrected');
  const replacement=(await x.make('replacement',{...x.data,title:'Corrected synthetic replacement',adjustmentVersionId:corrected.result.versionId,targetJournalId:posted.result.journalId},'-replacement')).result.record,replacementPost=await x.post(replacement.id,'-replacement');
  const historical=await withScope(db.pool,f.writer,c=>reviewBookRows(c,entry.packet.bankAccountCode,f.foundation.profile.id,f.day,afterEntry,'cash-payment-adjustment-v1'));
  assert.deepEqual(historical.filter((r:any)=>r.ledger==='adjustment').map((r:any)=>[r.journalId,r.amountCents,r.eligible]),[[posted.result.journalId,'-125',true]]);
  const now=await withScope(db.pool,f.writer,c=>reviewBookRows(c,entry.packet.bankAccountCode,f.foundation.profile.id,f.day,undefined,'cash-payment-adjustment-v1')),adjustments=now.filter((r:any)=>r.ledger==='adjustment');
  assert.equal(adjustments.length,3);assert.equal(adjustments.reduce((n:bigint,r:any)=>n+BigInt(r.amountCents),0n),-125n);
  assert.equal(adjustments.find((r:any)=>r.journalId===posted.result.journalId)?.reversedAtCutoff,true);assert.equal(adjustments.find((r:any)=>r.journalId===reversePost.result.journalId)?.amountCents,'125');assert.equal(adjustments.find((r:any)=>r.journalId===replacementPost.result.journalId)?.eligible,true);
  let preparation=await f.getBank(next.reconciliation.id);await bankPreparationCommand(db.pool,f.writer,'revise',{reason:'Refresh the synthetic reversal and replacement book activity'},'comparison-preparation-revise',preparation.id,preparation.revision);preparation=await f.getBank(preparation.id);
  await bankPreparationCommand(db.pool,f.writer,'update',{data:preparation.data},'comparison-preparation-update',preparation.id,preparation.revision);preparation=await f.getBank(preparation.id);
  const refreshed=await f.approveBank(preparation.id,preparation.revision,'comparison-preparation-refresh');
  const initialData=f.reviewData({id:preparation.id,versionId:refreshed.result.versionId},{previousReviewId:first.review.id,previousReviewVersionId:first.reviewPin.versionId,openingDeclaration:''});
  const review=(await f.createReview(initialData,'comparison-review')).result.record;
  const data={...initialData,matches:[{bankKey:first.items[0].key,bookKey:'book:adjustment:'+replacementPost.result.journalId}],reversalPairs:[{bookKey:'book:adjustment:'+posted.result.journalId,reversalKey:'book:adjustment:'+reversePost.result.journalId,reason:'Exact opposite synthetic correction'}],dispositions:[{itemKey:review.packet.calculation.closingOutstanding.find((r:any)=>r.externalId==='H-NEXT-INTEREST').key,classification:'interest',reason:'Explicit unposted interest follow-up',followUpOn:f.day}]};
  await bankReviewCommand(db.pool,f.writer,'update',{data},'comparison-review-match',review.id,1);await f.approveReview(review.id,2,'comparison-review');const final=await f.getReview(review.id);
  assert.equal(final.packet.calculation.totals.residualDifferenceCents,'0');assert.equal(final.packet.calculation.closingOutstanding.length,1);assert.equal(final.packet.calculation.closingOutstanding[0].externalId,'H-NEXT-INTEREST');
  assert.deepEqual(await bankReviewRead(db.pool,f.writer,'export',{id:first.review.id}),auditBefore);
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'bank-adjustment-shadow:read') WHERE id=$1",[f.writer.subject]);
  try{await assert.rejects(bankReviewRead(db.pool,f.writer,'get',{id:review.id}),{code:'FORBIDDEN'});await bankReviewRead(db.pool,f.writer,'get',{id:first.review.id});}finally{await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'bank-adjustment-shadow:read') WHERE id=$1",[f.writer.subject]);}
  await legacyBranchTransfer(db,f.writer,evidenceJob.id,1,f.job.branchId);
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchA2Id]));await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=array_remove(branch_ids,$2::uuid) WHERE id=$1',[f.writer.subject,branchA2Id]);
  try{await assert.rejects(bankReviewRead(db.pool,f.writer,'get',{id:review.id}),{code:'FORBIDDEN'});await bankReviewRead(db.pool,f.writer,'get',{id:first.review.id});}finally{await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[f.writer.subject,f.writer.branchIds]);}
  // Existing recovery requires the retained job proof's original branch; restore it before checking manifests.
  await legacyBranchTransfer(db,f.writer,evidenceJob.id,2,branchA2Id);
  const ledger=await bankAdjustmentShadowManifest(db.pool,f.writer);assert.equal(ledger.journals.length,3);
  const request:any={kind:'jobs',key:'comparison-restore-job',payload:{branchId:f.job.branchId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'COMPARISON-REPLAY',name:'Synthetic bank comparison recovery replay',state:'draft'}};
  await createRecord(db.pool,f.ctx,request);const restored:any=await verifyRestore({collectionCoverage:{mode:'legacy_not_checked'},context:f.writer,replayContext:f.ctx,request,replaceSyntheticSchema:true});assert.equal(restored.bankReviewMatch,true);assert.equal(restored.bankAdjustmentShadowMatch,true);assert.equal(restored.bankAdjustmentShadowJournals,3);
 }finally{delete process.env.ROOF_BANK_ADJUSTMENT_SHADOW_POSTING;await db.close();}
});

test('refreshed comparison still protects original private journal branch after a job moves',async t=>{
 const db=await setupDatabase();try{
  process.env.ROOF_BANK_ADJUSTMENT_SHADOW_POSTING='synthetic_only';const f:any=await bankAdjustmentFixture(db,{seed:false});f.db=db;
  const yesterday=shiftDay(f.day,-1);if(yesterday.slice(0,7)!==f.day.slice(0,7)){t.skip('Requires two consecutive days in the synthetic open period');return;}
  const first=await f.prepareAdjustmentReview({day:yesterday,rows:[{externalId:'H-TRANSFER-FEE',amountCents:'-125',classification:'bank_fee'}]},'comparison-transfer-first'),x=await setup(f,first,f.day,'comparison-transfer');
  const job=(await createRecord(db.pool,f.writer,{kind:'jobs',key:'comparison-transfer-job',payload:{branchId:branchA2Id,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'COMPARISON-TRANSFER',name:'Synthetic private journal branch evidence'}})).result.record;
  const file=(await uploadDocument(db.pool,f.writer,{jobId:job.id,key:'comparison-transfer-proof',filename:'private-proof.png',mediaType:'image/png',bytes:receiptPng},{scanner:receiptScanner})).result,proof={jobId:job.id,documentId:file.document.id,versionId:file.version.id};x.data.documents=[...f.documents,proof];
  const entry=(await x.make('entry',x.data,'-entry')).result.record;await x.post(entry.id,'-entry');await legacyBranchTransfer(db,f.writer,job.id,1,f.job.branchId);
  const next=await f.preparePeriod({rows:[{externalId:'H-TRANSFER-NEXT',amountCents:'250'}],bankOpeningCents:'9875',bankClosingCents:'10125',bookOpeningCents:'10000'},'comparison-transfer-next'),record=await f.getBank(next.reconciliation.id);
  const flattened=record.packet.sourceProofs.find((p:any)=>p.versionId===proof.versionId),nested=record.packet.bookRows.find((r:any)=>r.ledger==='adjustment').journalEvidence.packet.documents.find((p:any)=>p.versionId===proof.versionId);
  assert.equal(flattened.branchId,f.job.branchId);assert.equal(nested.branchId,branchA2Id);
  await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=clock_timestamp() WHERE id=$1',[branchA2Id]));await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=array_remove(branch_ids,$2::uuid) WHERE id=$1',[f.writer.subject,branchA2Id]);
  try{
   for(const kind of ['get','versions','export'] as const)await assert.rejects(bankPreparationRead(db.pool,f.writer,kind,{id:record.id}),{code:'FORBIDDEN'});
   await assert.rejects(bankPreparationCommand(db.pool,f.writer,'create',{kind:'reconciliation',data:record.data},'comparison-transfer-next-reconciliation'),{code:'FORBIDDEN'});
   await bankReviewRead(db.pool,f.writer,'get',{id:first.review.id});
  }finally{await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.branch SET disabled_at=NULL WHERE id=$1',[branchA2Id]));await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[f.writer.subject,f.writer.branchIds]);}
  // The existing manifest's moved-job recovery limitation is deliberately not claimed here.
 }finally{delete process.env.ROOF_BANK_ADJUSTMENT_SHADOW_POSTING;await db.close();}
});

test('backdated synthetic activity blocks extending an earlier reviewed period while its audit remains frozen',async t=>{
 const db=await setupDatabase();try{
  process.env.ROOF_BANK_ADJUSTMENT_SHADOW_POSTING='synthetic_only';const f:any=await bankAdjustmentFixture(db,{seed:false});f.db=db;
  const yesterday=shiftDay(f.day,-1);if(yesterday.slice(0,7)!==f.day.slice(0,7)){t.skip('Requires two consecutive days in the synthetic open period');return;}
  const first=await f.prepareAdjustmentReview({day:yesterday,rows:[{externalId:'H-BACKDATED-FEE',amountCents:'-125',classification:'bank_fee'}]},'comparison-backdated-first');
  const auditBefore=await bankReviewRead(db.pool,f.writer,'export',{id:first.review.id}),x=await setup(f,first,yesterday,'comparison-backdated'),entry=(await x.make('entry',x.data,'-entry')).result.record;await x.post(entry.id,'-entry');
  const next=await f.preparePeriod({rows:[{externalId:'H-BACKDATED-NEXT',amountCents:'250'}],bankOpeningCents:'9875',bankClosingCents:'10125',bookOpeningCents:'10000'},'comparison-backdated-next');
  const input=f.reviewData(next.reconciliationPin,{previousReviewId:first.review.id,previousReviewVersionId:first.reviewPin.versionId,openingDeclaration:''});
  await assert.rejects(f.createReview(input,'comparison-backdated-successor'),{code:'BANK_REVIEW_SOURCE_CHANGED'});
  assert.deepEqual(await bankReviewRead(db.pool,f.writer,'export',{id:first.review.id}),auditBefore);
  const ledger=await bankAdjustmentShadowManifest(db.pool,f.writer);assert.equal(ledger.journals.length,1);
 }finally{delete process.env.ROOF_BANK_ADJUSTMENT_SHADOW_POSTING;await db.close();}
});

test('new bank reviews require explicit refresh and independent acceptance of a retained legacy comparison',async()=>{
 const db=await setupDatabase();try{
  const f:any=await bankReviewFixture(db),period=await f.preparePeriod({rows:[{externalId:'H-LEGACY-LINE',amountCents:'250'}],bankOpeningCents:'10000',bankClosingCents:'10250',bookOpeningCents:'10000'},'comparison-legacy');
  // Model an actually retained pre-upgrade comparison: all historical snapshots,
  // root and receipts stay coherent, with the original markerless ledger basis.
  await withScope(db.owner,f.writer,async c=>{
   const versions=(await c.query('SELECT * FROM roof_ops.bank_preparation_version WHERE record_id=$1 ORDER BY number',[period.reconciliation.id])).rows;
   let previous:any=null;
   for(const version of versions){const snapshot=structuredClone(version.snapshot);delete snapshot.packet.bookLedgerMode;const {basisSha256:_old,...basis}=snapshot.packet;snapshot.packet.basisSha256=proposalHash(basis);
    await c.query('UPDATE roof_ops.bank_preparation_version SET snapshot=$2,snapshot_sha256=$3 WHERE id=$1',[version.id,snapshot,proposalHash(snapshot)]);
    await c.query("UPDATE roof_ops.bank_preparation_command SET response=jsonb_set(response,'{record}',$2::jsonb,false) WHERE response->>'versionId'=$1",[version.id,JSON.stringify(snapshot)]);
    if(version.action==='accept'){const requestHash=proposalHash({action:'accept',id:period.reconciliation.id,expected:version.number-1,p:{reason:version.reason,sha256:proposalHash(previous)}});await c.query("UPDATE roof_ops.bank_preparation_command SET request_hash=$2 WHERE response->>'versionId'=$1",[version.id,requestHash]);}
    if(version.number===versions.length)await c.query('UPDATE roof_ops.bank_preparation_record SET packet=$2 WHERE id=$1',[period.reconciliation.id,snapshot.packet]);
    previous=snapshot;
   }
  });
  const input=f.reviewData(period.reconciliationPin);await assert.rejects(f.createReview(input,'comparison-legacy-review'),{code:'BANK_REVIEW_SOURCE_CHANGED'});
  let record=await f.getBank(period.reconciliation.id);await bankPreparationCommand(db.pool,f.writer,'revise',{reason:'Explicitly refresh the legacy comparison basis'},'comparison-legacy-revise',record.id,record.revision);record=await f.getBank(record.id);
  await bankPreparationCommand(db.pool,f.writer,'update',{data:record.data},'comparison-legacy-update',record.id,record.revision);record=await f.getBank(record.id);assert.equal(record.packet.bookLedgerMode,'cash-payment-adjustment-v1');
  const accepted=await f.approveBank(record.id,record.revision,'comparison-legacy-refresh');const refreshed={id:record.id,versionId:accepted.result.versionId};
  const review=(await f.createReview(f.reviewData(refreshed),'comparison-current-review')).result.record;assert.equal(review.packet.source.snapshot.packet.bookLedgerMode,'cash-payment-adjustment-v1');
 }finally{await db.close();}
});
