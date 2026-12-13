import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {bankReviewFixture} from './helpers/bank-review-fixture.js';
import {shiftDay} from './helpers/vendor-statement-fixture.js';
import {withScope} from '../src/db/scope.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {bankReviewCommand as command} from '../src/bank-reviews/service.js';
import {bankReviewManifest} from '../src/bank-reviews/manifest.js';
import {financeCommand,financeRead} from '../src/finance/service.js';

/** Corrupt only the marker-verified fixture database, then restore every altered row. */
test('bank review recovery rejects a coherently stale predecessor and individually valid duplicate initial chains',async()=>{
 const db=await setupDatabase();
 try{
  const f=await bankReviewFixture(db),yesterday=shiftDay(f.day,-1);
  // Discarding a pending finance correction appends an accepted head while the
  // current effective acceptance remains the earlier version used by bank policy.
  const chart=await f.getFinance(f.foundation.chart.id);
  await financeCommand(db.pool,f.writer,'revise',{reason:'Pending chart correction that will be discarded'},'recovery-finance-revise',chart.id,chart.revision);
  await financeCommand(db.pool,f.writer,'discard',{reason:'Retain the independently accepted chart'},'recovery-finance-discard',chart.id,chart.revision+1);
  const retainedChart:any=await financeRead(db.pool,f.writer,'get',{id:chart.id});
  assert.equal(retainedChart.state,'accepted');assert.equal(retainedChart.effectiveRevision,chart.effectiveRevision);assert.ok(retainedChart.revision>retainedChart.effectiveRevision);
  const p1=await f.preparePeriod({day:yesterday,rows:[{externalId:'RECOVERY-PRIOR-250',amountCents:'250'}],bankOpeningCents:'10000',bankClosingCents:'10250',bookOpeningCents:'10000'},'recovery-prior');
  const initial=(await f.createReview(f.reviewData(p1.reconciliationPin),'recovery-prior-create')).result.record;
  await command(db.pool,f.writer,'update',{data:{...initial.data,dispositions:f.dispositionsFor(initial,yesterday)}},'recovery-prior-classify',initial.id,1);
  const oldAcceptance=await f.approveReview(initial.id,2,'recovery-prior');
  const oldVersion=(await withScope(db.owner,f.writer,c=>c.query('SELECT * FROM roof_ops.bank_review_version WHERE id=$1',[oldAcceptance.result.versionId]))).rows[0];
  assert.equal(oldVersion.number,4);
  const oldPin={id:initial.id,versionId:oldVersion.id,sha256:oldVersion.snapshot_sha256,snapshot:oldVersion.snapshot};

  // The new title changes the accepted identity while leaving the numerical carry
  // and source evidence equal. A calculation-only check cannot detect a stale pin.
  await command(db.pool,f.writer,'revise',{reason:'Independently correct the prior review title'},'recovery-prior-revise',initial.id,4);
  await command(db.pool,f.writer,'update',{data:{...oldVersion.snapshot.data,title:'Corrected prior review identity'}},'recovery-prior-update',initial.id,5);
  const newAcceptance=await f.approveReview(initial.id,6,'recovery-prior-corrected');
  assert.equal(newAcceptance.result.record.revision,8);
  assert.deepEqual(newAcceptance.result.record.packet.calculation,oldVersion.snapshot.packet.calculation);
  const p2=await f.preparePeriod({rows:[{externalId:'RECOVERY-CURRENT-FEE',amountCents:'-100'}],bankOpeningCents:'10250',bankClosingCents:'10150',bookOpeningCents:'10000'},'recovery-current');
  const childData=f.reviewData(p2.reconciliationPin,{previousReviewId:initial.id,previousReviewVersionId:newAcceptance.result.versionId,openingDeclaration:''});
  const child=(await f.createReview(childData,'recovery-child-create')).result.record;
  const before=await bankReviewManifest(db.pool,f.writer);
  const saved=await withScope(db.owner,f.writer,async c=>({
   version:(await c.query('SELECT * FROM roof_ops.bank_review_version WHERE record_id=$1 AND number=1',[child.id])).rows[0],
   receipt:(await c.query('SELECT * FROM roof_ops.bank_review_command WHERE record_id=$1',[child.id])).rows[0]
  }));
  const stale=structuredClone(saved.version.snapshot);
  stale.data.previousReviewVersionId=oldPin.versionId;stale.packet.previous=oldPin;
  const {basisSha256:ignored,...basis}=stale.packet;void ignored;stale.packet.basisSha256=proposalHash(basis);
  const response={...saved.receipt.response,record:stale},requestHash=proposalHash({action:'create',id:null,expected:null,p:{kind:'review',data:stale.data}});
  await withScope(db.owner,f.writer,async c=>{
   await c.query('UPDATE roof_ops.bank_review_record SET data=$2,packet=$3 WHERE id=$1',[child.id,stale.data,stale.packet]);
   await c.query('UPDATE roof_ops.bank_review_version SET snapshot=$2,snapshot_sha256=$3 WHERE id=$1',[saved.version.id,stale,proposalHash(stale)]);
   await c.query('UPDATE roof_ops.bank_review_command SET response=$2,request_hash=$3 WHERE record_id=$1',[child.id,response,requestHash]);
  });
  try{
   await assert.rejects(bankReviewManifest(db.pool,f.writer),(e:any)=>e.code==='BANK_REVIEW_INTEGRITY'&&/dependency was not current accepted at capture\/review/.test(e.message));
  }finally{
   await withScope(db.owner,f.writer,async c=>{
    await c.query('UPDATE roof_ops.bank_review_record SET data=$2,packet=$3 WHERE id=$1',[child.id,saved.version.snapshot.data,saved.version.snapshot.packet]);
    await c.query('UPDATE roof_ops.bank_review_version SET snapshot=$2,snapshot_sha256=$3 WHERE id=$1',[saved.version.id,saved.version.snapshot,saved.version.snapshot_sha256]);
    await c.query('UPDATE roof_ops.bank_review_command SET response=$2,request_hash=$3 WHERE record_id=$1',[child.id,saved.receipt.response,saved.receipt.request_hash]);
   });
  }
  assert.deepEqual(await bankReviewManifest(db.pool,f.writer),before);

  // Retire only this unaccepted child fixture so the other reconciliation can
  // exercise a second initial root. No preview/hosted row or real record is touched.
  await withScope(db.owner,f.writer,async c=>{
   await c.query('DELETE FROM roof_ops.bank_review_command WHERE record_id=$1',[child.id]);
   await c.query('DELETE FROM roof_ops.bank_review_version WHERE record_id=$1',[child.id]);
   await c.query('DELETE FROM roof_ops.bank_review_record WHERE id=$1',[child.id]);
  });
  const oneChain=await bankReviewManifest(db.pool,f.writer),priorRoot=(await withScope(db.owner,f.writer,c=>c.query('SELECT state,effective_revision FROM roof_ops.bank_review_record WHERE id=$1',[initial.id]))).rows[0];
  let duplicateId:string|undefined;
  await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.bank_review_record SET state='voided',effective_revision=NULL WHERE id=$1",[initial.id]));
  try{
   duplicateId=(await f.createReview(f.reviewData(p2.reconciliationPin,{title:'Individually valid but conflicting initial chain'}),'recovery-duplicate-genesis')).result.record.id;
  }finally{
   await withScope(db.owner,f.writer,c=>c.query('UPDATE roof_ops.bank_review_record SET state=$2,effective_revision=$3 WHERE id=$1',[initial.id,priorRoot.state,priorRoot.effective_revision]));
  }
  assert.ok(duplicateId);
  try{
   await assert.rejects(bankReviewManifest(db.pool,f.writer),(e:any)=>e.code==='BANK_REVIEW_INTEGRITY'&&/multiple initial chains/.test(e.message));
  }finally{
   await withScope(db.owner,f.writer,async c=>{
    await c.query('DELETE FROM roof_ops.bank_review_command WHERE record_id=$1',[duplicateId]);
    await c.query('DELETE FROM roof_ops.bank_review_version WHERE record_id=$1',[duplicateId]);
    await c.query('DELETE FROM roof_ops.bank_review_record WHERE id=$1',[duplicateId]);
   });
  }
  assert.deepEqual(await bankReviewManifest(db.pool,f.writer),oneChain);
 }finally{await db.close();}
});
