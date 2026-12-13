import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimCommand} from '../src/claims/service.js';
import {withScope} from '../src/db/scope.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {supplementCommand} from '../src/supplements/service.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('claim handoff downloads the verified current claim, exact active links and latest check balances, with an audit tied to the bytes',async()=>{
  const f=await manualClaimFixture({collections:true,collectionExport:true});
  try {
    const path='/handoff',exportPath='/handoff/export';
    const preview=async()=>{
      const response=await f.get(path,'reader');
      assert.equal(response.statusCode,200,response.body);
      const result=response.json();
      assert.equal(result.snapshotSha256,proposalHash(result.report));
      return result;
    };
    const exportFile=(hash:string,actor='writer')=>f.app.inject({method:'POST',url:f.url+exportPath,
      headers:{authorization:actor},payload:{expectedSha256:hash}});
    const audit=()=>withScope(f.db.owner,f.writer,async c=>(await c.query(
      'SELECT export_id,member_id,claim_id,branch_id,snapshot_sha256,sha256,bytes::text AS bytes FROM roof_ops.claim_handoff_export_audit WHERE claim_id=$1 ORDER BY captured_at,export_id',[f.claim.id])).rows);
    const postings=()=>withScope(f.db.pool,f.writer,async c=>(await c.query(`SELECT
      (SELECT count(*) FROM roof_ops.cash_record) cash,(SELECT count(*) FROM roof_ops.cash_shadow_journal) cash_journal,
      (SELECT count(*) FROM roof_ops.billing_record) ar,(SELECT count(*) FROM roof_ops.ar_shadow_journal) ar_journal,
      (SELECT count(*) FROM roof_ops.bank_preparation_record) deposits`)).rows[0]);
    const financialBefore=await postings();
    const initial=await preview(),empty=initial.report;
    assert.equal(empty.format,'roofus-claim-handoff-v1');
    assert.equal(empty.financialEffect,'none');
    assert.equal(empty.claim.id,f.claim.id);
    assert.equal(empty.job.id,f.job.id);
    assert.deepEqual([empty.comparison.carrier,empty.comparison.contractor,empty.comparison.differenceCents,empty.comparison.lines],
      [null,null,null,[]]);
    assert.deepEqual(empty.worksheet,{status:'missing',latest:null});
    assert.equal(empty.carrierStatement,null);
    assert.deepEqual(empty.supplements,{count:0,requestedCents:null,activeLinkedCents:null,items:[]});
    assert.deepEqual(empty.heldChecks,{count:0,faceCents:null,releasedCents:null,remainingCents:null,items:[]});
    assert.deepEqual(empty.missingEvidence,['carrier_estimate','contractor_scope','variance_worksheet','carrier_statement','supplements','held_checks']);
    assert.deepEqual(await audit(),[]);
    assert.equal((await f.get(path,'reviewer')).statusCode,403);
    const hidden=await f.get(path,'offsite');
    assert.ok([403,404].includes(hidden.statusCode),hidden.body);
    assert.equal((await exportFile(initial.snapshotSha256,'reader')).statusCode,403);
    assert.deepEqual(await audit(),[]);
    const createSupplement=async(title:string,requestedCents:string,claimId=f.claim.id)=>(await supplementCommand(f.db.pool,f.writer,'create',{
      claimId,claimRevision:1,data:{title,requestedCents,status:'draft',reference:'',description:'',notes:'',observedDate:'',responseCents:null}
    },randomUUID())).result.record;
    const zero=await createSupplement('Zero-dollar supplement','0');
    const explicit=(await preview()).report;
    assert.deepEqual([explicit.supplements.count,explicit.supplements.requestedCents,explicit.supplements.activeLinkedCents],[1,'0','0']);

    const other=(await claimCommand(f.db.pool,f.writer,'create',{jobId:f.job.id,jobRevision:f.job.revision,
      data:{...f.claimData,claimReference:'SEPARATE-CLAIM'}},randomUUID())).result.record;
    await createSupplement('PRIVATE SUPPLEMENT ON OTHER CLAIM','999999',other.id);
    const expectEvent=async(suffix:string,body:object,actor='writer')=>{
      const response=await f.post(suffix,body,randomUUID(),actor);
      assert.equal(response.statusCode,201,response.body);
      return response.json().event;
    };
    const pinned={expectedRevision:0,expectedSha256:null,claimSha256:empty.claim.sha256,sourceReference:'Étude de toiture'};
    const carrier=await expectEvent('/carrier-estimate',{...pinned,estimateDate:f.day,lines:[{code:'ROOF',description:'Flashing',amountCents:'0'}]});
    const contractor=await expectEvent('/contractor-scope',{...pinned,estimateDate:f.day,lines:[{code:'ROOF',description:'Flashing',amountCents:'100'}]});
    const prepared=await expectEvent('/variance-worksheet',{action:'prepare',expectedRevision:0,expectedSha256:null,
      carrierSha256:carrier.sha256,contractorSha256:contractor.sha256,decisions:[{code:'ROOF',disposition:'pursue_supplement',note:'Request flashing'}]});
    const worksheet=await expectEvent('/variance-worksheet',{action:'approve',expectedRevision:prepared.revision,expectedSha256:prepared.sha256},'reviewer');
    const statement=await expectEvent('/carrier-statement',{...pinned,statementDate:f.day,rcvCents:'10',statedAcvCents:'10',
      recoverableDepreciationCents:'0',nonrecoverableDepreciationCents:'0',deductibleCents:null,statedPriorPaymentsCents:'0'});
    const supplement=await createSupplement('Roof flashing','100');
    const linkPath='/v1/supplements/'+supplement.id+'/worksheet-links';
    const linkBasis=(await f.app.inject({url:linkPath,headers:{authorization:'writer'}})).json();
    const linked=await f.app.inject({url:linkPath,method:'POST',headers:{authorization:'writer','idempotency-key':randomUUID()},
      payload:{expectedRevision:0,supplementRevision:supplement.revision,supplementSha256:linkBasis.supplement.sha256,
        worksheetRevision:worksheet.revision,worksheetSha256:worksheet.sha256,codes:['ROOF']}});
    assert.equal(linked.statusCode,201,linked.body);
    const register={claimSha256:empty.claim.sha256,kind:'mortgage_held',holder:'Fixture lender',sourceReference:'Mortgage checks',checkDate:f.day};
    const check1=await expectEvent('/held-checks',{...register,checkReference:'CHECK-A',faceCents:'700'});
    const check2=await expectEvent('/held-checks',{...register,checkReference:'CHECK-B',faceCents:'300'});
    const draw=(event:{checkId:string;revision:number;sha256:string},ref:string,amountCents:string)=>expectEvent('/held-checks/'+event.checkId+'/releases',{
      claimSha256:empty.claim.sha256,expectedRevision:event.revision,expectedSha256:event.sha256,releaseReference:ref,sourceReference:'Lender draw',releaseDate:f.day,amountCents
    });
    const partial=await draw(check1,'DRAW-1','350');
    const old=await preview();
    const latestA=await draw(partial,'DRAW-2','200'),latestB=await draw(check2,'DRAW-3','100');
    assert.equal((await exportFile(old.snapshotSha256)).statusCode,409);
    assert.deepEqual(await audit(),[]);
    const full=await preview(),report=full.report;
    assert.deepEqual(report.missingEvidence,[]);
    assert.deepEqual([report.comparison.carrier.sha256,report.comparison.contractor.sha256,report.comparison.carrierSubtotalCents,
      report.comparison.contractorSubtotalCents,report.comparison.differenceCents],[carrier.sha256,contractor.sha256,'0','100','100']);
    assert.deepEqual([report.worksheet.status,report.worksheet.latest.sha256,report.carrierStatement.sha256],['approved',worksheet.sha256,statement.sha256]);
    assert.deepEqual([report.supplements.count,report.supplements.requestedCents,report.supplements.activeLinkedCents],[2,'100','100']);
    const summaries=new Map<string,{sha256:string;activeLinkedCents:string}>(report.supplements.items.map((s:{id:string})=>[s.id,s]));
    assert.deepEqual([summaries.get(supplement.id)?.sha256,summaries.get(zero.id)?.activeLinkedCents],[proposalHash(supplement),'0']);
    const linkedSummary=report.supplements.items.find((s:{id:string})=>s.id===supplement.id);
    const link=linked.json().event;
    assert.match(linkedSummary.journalSha256,/^[a-f0-9]{64}$/);
    assert.deepEqual(linkedSummary.activeLines,[{code:'ROOF',amountCents:'100',linkId:link.id,linkRevision:link.revision,
      worksheetRevision:worksheet.revision,worksheetSha256:worksheet.sha256}]);
    assert.deepEqual([report.heldChecks.count,report.heldChecks.faceCents,report.heldChecks.releasedCents,report.heldChecks.remainingCents],[2,'1000','650','350']);
    assert.deepEqual(report.heldChecks.items.map((i:{sha256:string})=>i.sha256).sort(),[latestA.sha256,latestB.sha256].sort());
    const cross=await f.app.inject({method:'POST',url:'/v1/claims/'+other.id+exportPath,
      headers:{authorization:'writer'},payload:{expectedSha256:full.snapshotSha256}});
    assert.equal(cross.statusCode,409,cross.body);
    const file=await exportFile(full.snapshotSha256);
    assert.equal(file.statusCode,200,file.body);
    assert.match(String(file.headers['content-type']),/application\/json/);
    assert.match(String(file.headers['content-disposition']),/attachment/i);
    const bytes=file.rawPayload;
    const digest=createHash('sha256').update(bytes).digest('hex');
    const exported=file.json();
    assert.deepEqual(exported.report,report);
    assert.equal(exported.snapshotSha256,full.snapshotSha256);
    assert.deepEqual([file.headers['x-content-sha256'],file.headers['x-snapshot-sha256'],file.headers['x-export-id']],
      [digest,full.snapshotSha256,exported.exportId]);
    assert.equal(exported.report.carrierStatement.sourceReference,pinned.sourceReference);
    assert.ok(!file.body.includes('PRIVATE SUPPLEMENT ON OTHER CLAIM'));
    assert.deepEqual(await audit(),[{export_id:exported.exportId,member_id:f.writer.subject,claim_id:f.claim.id,branch_id:f.job.branchId,
      snapshot_sha256:full.snapshotSha256,sha256:digest,bytes:String(bytes.byteLength)}]);
    const correction=await f.app.inject({url:linkPath+'/reversals',method:'POST',
      headers:{authorization:'writer','idempotency-key':randomUUID()},payload:{expectedRevision:link.revision,expectedCorrectionRevision:0,
        supplementRevision:supplement.revision,supplementSha256:link.supplement.sha256,linkId:link.id,linkSha256:link.sha256,reason:'Scope corrected'}});
    assert.equal(correction.statusCode,201,correction.body);
    assert.equal((await exportFile(full.snapshotSha256)).statusCode,409);
    const revised=(await preview()).report;
    const reversed=revised.supplements.items.find((s:{id:string})=>s.id===supplement.id);
    assert.deepEqual([revised.supplements.activeLinkedCents,reversed.activeLines,reversed.correctionRevision],['0',[],1]);
    assert.notEqual(reversed.journalSha256,linkedSummary.journalSha256);
    assert.equal((await audit()).length,1);
    assert.deepEqual(await postings(),financialBefore);
  } finally {await f.close();}
});
