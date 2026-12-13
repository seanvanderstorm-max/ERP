import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {proposalHash} from '../src/proposals/presentation.js';
import {withScope} from '../src/db/scope.js';
import {deficiencyFixture} from './helpers/depreciation-deficiency.js';
import {depreciationFixture,fileHead} from './helpers/depreciation-file.js';

type V=Record<string,any>;
const ext={kind:'external_reference',reference:'Carrier and controller source paperwork',sha256:null};
function saved(r:{statusCode:number;body:string;json():any}){assert.equal(r.statusCode,201,r.body);return r.json().event as V;}
const submit=(h:V,report:V,note='Reviewed all filing editions and their source matches.')=>({action:'review_recoverability',...fileHead(h),
  statementRevision:report.selectedStatement.revision,statementSha256:report.selectedStatement.sha256,reportSha256:report.sha256,note});

test('two filed editions preserve their own requested amounts and decisions while distinct allocated receipt cents across the file can exceed a revised ceiling',async()=>{
  const f=await deficiencyFixture(),R=f.F+'/recoverability',X='/collection-applications/external';
  try{
    const original=f.opening.data.statement,next=await f.statement(original,'10000','Revised carrier calculation');
    const decide=(h:V,filing:V,ref:string)=>f.post(f.F,{action:'record_carrier_decision',...fileHead(h),filingId:filing.id,filingSha256:filing.sha256,decisionDate:filing.data.filedDate,
      carrierReference:ref,approvedCents:'9000',approvedReason:'Verified roofing benefit',deniedCents:'1000',deniedReason:'Uncovered work',evidence:ext});
    const a=saved(await decide(f.filed,f.filed,'Carrier decision first filing'));
    const edition=saved(await f.post(f.F,{...f.packet,...fileHead(a),priorPacketSha256:f.edition.sha256,reason:'Different filing amount approved for resubmission',
      requests:[{...f.packet.requests[0]!,amountCents:'18000'}]}));
    const review=saved(await f.review(edition,edition));
    const filed=saved(await f.post(f.F,{...f.filing,...fileHead(review),packetVersion:2,packetSha256:edition.sha256,reviewSha256:review.sha256,carrierReference:'Second filing detail'}));
    const b=saved(await decide(filed,filed,'Decision specific to second filing'));
    const s=saved(await f.post(X,{action:'record',sourceSystem:'Sage 50',accountReference:'Controller books',invoiceReference:'Roof-77',invoiceDate:'2020-01-01',invoiceCents:'20000',
      payerRole:'carrier',payerName:'Claim carrier',receiptReference:'REC-88',receiptTrace:'ACH-88',receiptDate:'2020-08-01',receiptCents:'13000',
      applicationReference:'APP-88',applicationDate:'2020-08-01',appliedCents:'13000',evidence:ext}));
    const v=saved(await f.post(X+'/'+s.id,{action:'verify',...fileHead(s),reason:'Compared source books'},randomUUID(),'reviewer'));
    const match=(head:V,decision:V)=>f.post(f.F,{action:'match_decision_receipt',...fileHead(head),decisionId:decision.id,decisionSha256:decision.sha256,
      source:{kind:'external',sourceId:s.id,reviewSha256:v.sha256},amountCents:'6000',sourceReference:'Applied actual carrier receipt'});
    const m1=saved(await match(b,a)),before=(await f.get(R)).json().report,m2=saved(await match(m1,b));
    const view=(await f.get(R+'?statementRevision=2')).json(),report=view.report;
    assert.equal(view.canReview,true);
    assert.deepEqual([report.originalMaximumCents,report.selectedMaximumCents,report.changeCents,report.distinctMatchedCents,report.distinctMatchedOverCents],['78000','10000','-68000','12000','2000']);
    assert.deepEqual(report.filings.map((r:V)=>[r.requestedCents,r.approvedCents,r.deniedCents,r.outstandingCents,r.matchedCents,r.remainingApprovedCents,r.requestedOverCents,r.approvedOverCents,r.matchedOverCents]),
      [['25000','9000','1000','15000','6000','3000','15000','0','0'],['18000','9000','1000','8000','6000','3000','8000','0','0']]);
    assert.deepEqual(report.filings.map((r:V)=>r.receiptMatches[0].match.id),[m1.id,m2.id]);
    assert.equal(report.current.filingId,filed.id);const {sha256,...facts}=report;assert.equal(proposalHash(facts),sha256);
    assert.equal((await f.post(f.F,submit(m2,before))).statusCode,409);
    const key=randomUUID(),cmd=submit(m2,report,'Checked the two filing editions.\nEscalated the combined $20 excess.');
    const retained=saved(await f.post(f.F,cmd,key));assert.deepEqual(retained.data.report,report);
    assert.deepEqual((await f.post(f.F,cmd,key)).json().event,retained);
    assert.equal((await f.get(R)).json().canReview,false);
    const undone=saved(await f.post(f.F,{action:'void_decision_match',...fileHead(retained),matchId:m1.id,matchSha256:m1.sha256,reason:'Misidentified first application',sourceReference:'Controller correction'}));
    const updated=(await f.get(R+'?statementRevision=2')).json();assert.equal(updated.canReview,true);assert.equal(updated.report.distinctMatchedOverCents,'0');
    assert.notEqual(updated.report.sha256,report.sha256);
    const s3=await f.statement(next,'2000','Lower revised amount'),newReport=(await f.get(R)).json().report;
    assert.deepEqual([newReport.selectedStatement.sha256,newReport.current.approvedOverCents,newReport.current.matchedOverCents],[s3.sha256,'7000','4000']);
    const recorded=saved(await f.post(f.F,submit(undone,newReport)));
    const history=(await f.get(f.F)).json().file.recoverabilityReviews;
    assert.deepEqual(history.items.map((r:V)=>r.report.selectedStatement.sha256),[next.sha256,s3.sha256]);assert.deepEqual(history.items[0].report,report);
    assert.deepEqual(history.latest.event,{id:recorded.id,revision:recorded.revision,sha256:recorded.sha256});
    assert.deepEqual((await f.get('/handoff')).json().report.depreciationFile.file.recoverabilityReviews,history);
    const linked=await withScope(f.db.pool,f.writer,c=>c.query("SELECT statement_revision,compared_statement_revision,compared_statement_sha256 FROM roof_ops.claim_depreciation_event WHERE action='review_recoverability' ORDER BY revision"),true);
    assert.deepEqual(linked.rows.map(r=>[r.statement_revision,r.compared_statement_revision,r.compared_statement_sha256]),[[1,2,next.sha256],[1,3,s3.sha256]]);
  }finally{await f.close();}
});

test('unstated recoverability, an explicit zero and the original edition remain distinct, with independent source and file-head validation',async()=>{
  const f=await depreciationFixture(),R=f.F+'/recoverability';
  try{
    assert.deepEqual((await f.get(R)).json(),{report:null,canReview:false});
    const original=await f.statement(null,'50000','Initial source'),opened=saved(await f.post(f.F,f.open(original)));
    const base=(await f.get(R)).json();assert.equal(base.canReview,false);assert.equal(base.report.changeCents,'0');
    assert.equal((await f.post(f.F,submit(opened,base.report))).statusCode,409);
    const missing=await f.statement(original,null,'Revision with no amount stated'),zero=await f.statement(missing,'0','Explicit zero'),
      unknown=(await f.get(R+'?statementRevision=2')).json().report,none=(await f.get(R)).json().report;
    assert.deepEqual([unknown.selectedMaximumCents,unknown.changeCents,unknown.distinctMatchedOverCents],[null,null,null]);
    assert.deepEqual([none.selectedMaximumCents,none.changeCents,none.distinctMatchedOverCents],['0','-50000','0']);
    assert.deepEqual(none.filings,[]);assert.equal(none.current,null);
    assert.equal((await f.get(R+'?statementRevision=0')).statusCode,400);assert.equal((await f.get(R+'?statementRevision=999')).statusCode,404);
    assert.ok([403,404].includes((await f.get(R,'offsite')).statusCode));assert.equal((await f.get(R,'reader')).json().canReview,false);
    assert.equal((await f.post(f.F,submit(opened,none),randomUUID(),'reader')).statusCode,403);
    assert.equal((await f.post(f.F,{...submit(opened,unknown),statementSha256:zero.sha256})).statusCode,409);
    assert.equal((await f.post(f.F,{...submit(opened,unknown),note:'  '})).statusCode,400);
    const r=saved(await f.post(f.F,submit(opened,unknown)));
    assert.equal((await f.post(f.F,submit(opened,none))).statusCode,409);
    assert.equal((await f.post(f.F,submit(r,unknown))).statusCode,409);
    const final=saved(await f.post(f.F,submit(r,none)));assert.equal(final.data.report.selectedStatement.sha256,zero.sha256);
    assert.equal((await f.get(f.F)).json().file.recoverableMaximumCents,'50000');
  }finally{await f.close();}
});
