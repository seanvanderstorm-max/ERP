import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {applicationFields} from '../src/claim-collections/collection-external-applications.js';
import {collectionCashAt} from '../src/claim-collections/collection-cash-as-of.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {calendarDay} from '../src/supplements/package-submissions.js';
import {createNativeCollectionApplication} from './helpers/collection-native-application.js';
import {setupDatabase} from './helpers/database.js';
import {deficiencyFixture} from './helpers/depreciation-deficiency.js';
import {fileHead} from './helpers/depreciation-file.js';

type V=Record<string,any>;
const F='/depreciation-file',P='/collection-applications',X=P+'/external';
const evidence={kind:'external_reference',reference:'Source accounting report, confirmed by controller',sha256:null};
const observation={action:'record',sourceSystem:'QuickBooks',accountReference:'Company operating books',invoiceReference:'INV-101',invoiceDate:'2020-03-01',
  invoiceCents:'20000',receiptReference:'REC-9',receiptTrace:'ACH-0009',receiptDate:'2020-04-01',receiptCents:'15000',payerRole:'carrier',
  payerName:'Actual carrier',applicationReference:'APP-9',applicationDate:'2020-04-02',appliedCents:'9000',evidence};
function saved(r:{statusCode:number;body:string;json():any}){assert.equal(r.statusCode,201,r.body);return r.json().event as V;}
const check=(s:V,action='verify')=>({action,...fileHead(s),reason:'Checked the original ledger references and amounts'});
function decision(head:V,filing:V,ref:string,amount='9000'){
  return {action:'record_carrier_decision',...fileHead(head),filingId:filing.id,filingSha256:filing.sha256,decisionDate:filing.data.filedDate,carrierReference:ref,
    approvedCents:amount,approvedReason:'Carrier confirmed this benefit',deniedCents:'0',deniedReason:null,evidence};
}
function match(head:V,approval:V,source:V,amountCents:string){
  return {action:'match_decision_receipt',...fileHead(head),decisionId:approval.id,decisionSha256:approval.sha256,source,amountCents,sourceReference:'Ledger reconciliation by controller'};
}
test('a verified external invoice application matches only its eligible approval, limits concurrent allocations and releases capacity on correction',async()=>{
  const f=await deficiencyFixture();
  try{
    const approve1=saved(await f.post(F,decision(f.filed,f.filed,'Notice A'))),approve2=saved(await f.post(F,decision(approve1,f.filed,'Notice B')));
    const key=randomUUID(),s=saved(await f.post(X,observation,key));
    assert.deepEqual((await f.get(P+'/candidates?kind=external')).json().items,[]);
    assert.equal((await f.post(X+'/'+s.id,check(s))).statusCode,409);
    assert.equal((await f.get(X,'reader')).statusCode,403);
    assert.ok([403,404].includes((await f.get(X,'offsite')).statusCode));
    assert.equal((await f.post(X,{...observation,receiptCents:'301'},key)).statusCode,400);
    assert.deepEqual((await f.post(X,observation,key)).json().event,s);
    const accepted=saved(await f.post(X+'/'+s.id,check(s),randomUUID(),'reviewer'));
    const source={kind:'external',sourceId:s.id,reviewSha256:accepted.sha256};
    const candidates=async()=>(await f.get(P+'/candidates?kind=external')).json().items;
    assert.equal((await candidates())[0].availableCents,'9000');
    assert.equal((await f.post(F,match(approve2,approve1,{...source,reviewSha256:s.sha256},'1'))).statusCode,409);
    const cmd=match(approve2,approve1,source,'6000'),matchKey=randomUUID(),first=saved(await f.post(F,cmd,matchKey));
    assert.deepEqual((await f.post(F,cmd,matchKey)).json().event,first);
    assert.equal(first.data.application.sourceStatus,'externally_recorded');assert.equal(first.data.application.bankClearanceVerified,false);
    assert.deepEqual((await candidates()).map((c:V)=>[c.matchedCents,c.availableCents]),[['6000','3000']]);
    assert.equal((await f.post(X+'/'+s.id,check(accepted,'void'))).statusCode,409);
    assert.equal((await f.post(F,match(first,approve1,source,'1000'))).statusCode,409);
    assert.equal((await f.post(F,match(first,approve2,source,'3001'))).statusCode,409);
    const contenders=await Promise.all([f.post(F,match(first,approve2,source,'3000')),f.post(F,match(first,approve2,source,'2500'))]);
    assert.deepEqual(contenders.map(v=>v.statusCode).sort(),[201,409]);
    const second=saved(contenders.find(r=>r.statusCode===201)!);
    const undone=saved(await f.post(F,{action:'void_decision_match',...fileHead(second),matchId:first.id,matchSha256:first.sha256,reason:'Correct source allocation',sourceReference:'Controller correction'}));
    const view=(await f.get(F)).json();
    assert.deepEqual(view.receiptMatches.items.map((m:V)=>m.status),['voided','recorded']);
    assert.deepEqual(view.receiptMatches.byDecision.map((d:V)=>d.matchedCents),['0',second.data.amountCents]);
    assert.deepEqual(view.voidableDecisionIds,[approve1.id]);assert.equal(view.sha256,undone.sha256);
    assert.deepEqual((await f.get('/handoff')).json().report.depreciationFile.file.receiptMatches,view.receiptMatches);
    assert.equal((await candidates())[0].availableCents,String(9000n-BigInt(second.data.amountCents)));
  }finally{await f.close();}
});

test('the reviewed manual source register preserves private evidence, prevents duplicate applications, and keeps homeowner and carrier sources distinct',async()=>{
  const f=await deficiencyFixture();
  try{
    const privateEvidence=await f.file(f.job.id,'accounting-source.pdf');
    const s=saved(await f.post(X,{...observation,evidence:privateEvidence})),accepted=saved(await f.post(X+'/'+s.id,check(s),randomUUID(),'reviewer'));
    const s2=saved(await f.post(X,{...observation,applicationReference:'App-9 ',sourceSystem:'Sage 50'}));
    assert.equal((await f.post(X+'/'+s2.id,check(s2),randomUUID(),'reviewer')).statusCode,409);
    const returned=saved(await f.post(X+'/'+s2.id,check(s2,'return'),randomUUID(),'reviewer'));assert.equal(returned.action,'return');
    const overflow=saved(await f.post(X,{...observation,applicationReference:'APP-10',appliedCents:'6001'}));
    assert.equal((await f.post(X+'/'+overflow.id,check(overflow),randomUUID(),'reviewer')).statusCode,409);
    const h=saved(await f.post(X,{...observation,receiptReference:'HOME-1',receiptTrace:'CHK-222',payerName:'Homeowner',payerRole:'homeowner',
      invoiceReference:'INV-H',applicationReference:'APP-H'}));const review=saved(await f.post(X+'/'+h.id,check(h),randomUUID(),'reviewer'));
    const homeowner=(await f.get(P+'/candidates?kind=external&role=homeowner')).json();
    assert.equal(homeowner.items[0].source.reviewSha256,review.sha256);
    const approved=saved(await f.post(F,decision(f.filed,f.filed,'Notice A')));
    assert.equal((await f.post(F,match(approved,approved,homeowner.items[0].source,'3000'))).statusCode,409);
    const page=(await f.get(X+'?limit=1')).json(),next=(await f.get(X+'?limit=1&afterId='+page.nextAfterId)).json();assert.notEqual(page.items[0].sourceId,next.items[0].sourceId);
    const undone=saved(await f.post(X+'/'+s.id,check(accepted,'void')));assert.equal(undone.action,'void');
    const detail=(await f.get(X+'/'+s.id)).json();assert.deepEqual(detail.item.record.evidence,privateEvidence);assert.deepEqual(detail.events.map((v:V)=>v.action),['record','verify','void']);
    assert.deepEqual((await f.get(P+'/candidates?kind=external')).json().items,[]);
  }finally{await f.close();}
});

test('a native accepted application and its verified external counterpart draw on a single receipt and invoice allocation across two carrier approvals',async()=>{
  const old=process.env.ROOF_AR_SHADOW_POSTING;process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';
  const db=await setupDatabase();
  try{
    const n=await createNativeCollectionApplication(db);
    const app=createApp({pool:db.pool,authenticate:async token=>token==='reviewer'?n.reviewer:n.writer});
    try{
      const url='/v1/claims/'+n.claim.id,get=(path:string)=>app.inject({url:url+path,headers:{authorization:'writer'}}),
        post=(path:string,payload:V,actor='writer')=>app.inject({method:'POST',url:url+path,payload,headers:{authorization:actor,'idempotency-key':randomUUID()}});
      const day=calendarDay(new Date().toISOString(),'America/Chicago');
      const c=(await get('/carrier-statement')).json(),s=saved(await post('/carrier-statement',{expectedRevision:0,expectedSha256:null,claimSha256:c.claimSha256,
        statementDate:day,sourceReference:'Signed carrier statement',rcvCents:'100000',statedAcvCents:null,recoverableDepreciationCents:'30000',
        nonrecoverableDepreciationCents:null,deductibleCents:null,statedPriorPaymentsCents:null}));
      const open=saved(await post(F,{action:'open',expectedRevision:0,expectedSha256:null,statementRevision:s.revision,statementSha256:s.sha256}));
      const req=saved(await post(F,{action:'require_evidence_item',...fileHead(open),itemName:'Completed roof',requirementReference:'Carrier instructions',ownerName:null}));
      const completed=saved(await post(F,{action:'record_completion_evidence',...fileHead(req),itemId:req.id,requirementSha256:req.sha256,completedDate:day,note:null,evidence}));
      const edition=saved(await post(F,{action:'prepare_packet',...fileHead(completed),priorPacketSha256:null,title:'Completed roof depreciation',reason:null,note:null,
        evidence:[{itemId:req.id,completionSha256:completed.sha256}],requests:[{code:'RF',description:'Roof depreciation',amountCents:'25000',evidenceItemIds:[req.id]}]}));
      const ready=saved(await post(F,{action:'review_packet',...fileHead(edition),packetVersion:1,packetSha256:edition.sha256,decision:'accept',reason:'Checked against carrier source'},'reviewer'));
      const filed=saved(await post(F,{action:'record_filing',...fileHead(ready),packetVersion:1,packetSha256:edition.sha256,reviewSha256:ready.sha256,
        filedDate:day,channel:'carrier_portal',carrierReference:'Receipt of filing',recipientName:null,evidence}));
      const a=saved(await post(F,decision(filed,filed,'Carrier A','10000'))),b=saved(await post(F,decision(a,filed,'Carrier B','10000')));
      const native=(await get(P+'/candidates?kind=roofus')).json().items[0];assert.deepEqual(native.source,n.source);
      const actual={action:'record',...Object.fromEntries(applicationFields.map(k=>[k,native[k]])),sourceSystem:'QuickBooks',accountReference:'Actual company books',evidence};
      const conflicting=saved(await post(X,{...actual,appliedCents:'9500'})),conflictingReview=saved(await post(X+'/'+conflicting.id,check(conflicting),'reviewer'));
      for(const kind of ['roofus','external']){
        const item=(await get(P+'/candidates?kind='+kind)).json().items[0];assert.equal(item.availableCents,'0');assert.ok(item.availabilityIssue);
        assert.equal((await post(F,match(b,a,item.source,'9500'))).statusCode,409);
      }
      saved(await post(X+'/'+conflicting.id,check(conflictingReview,'void')));
      const external=saved(await post(X,actual)),review=saved(await post(X+'/'+external.id,check(external),'reviewer'));
      const source={kind:'external',sourceId:external.id,reviewSha256:review.sha256};
      const m=saved(await post(F,match(b,a,n.source,'6000')));assert.equal(m.data.application.sourceStatus,'accepted_preparation');
      assert.equal((await post(F,match(m,a,source,'1'))).statusCode,409);
      assert.equal((await post(F,match(m,b,source,'3001'))).statusCode,409);
      assert.equal((await get(P+'/candidates?kind=external')).json().items[0].availableCents,'3000');
      const m2=saved(await post(F,match(m,b,source,'3000')));assert.equal(m2.data.application.sourceStatus,'externally_recorded');
      for(const kind of ['roofus','external']){
        const item=(await get(P+'/candidates?kind='+kind)).json().items[0];assert.deepEqual([item.receiptCents,item.appliedCents,item.matchedCents,item.availableCents],['17500','9000','9000','0']);
      }
      const rows=await withScope(db.pool,n.writer,c=>c.query("SELECT amount_cents,source_kind,external_review_id,application_version_id FROM roof_ops.collection_application_reservation WHERE action='allocate' ORDER BY amount_cents DESC"),true);
      assert.deepEqual(rows.rows.map(r=>[r.amount_cents,r.source_kind,r.external_review_id,r.application_version_id]),[['6000','roofus',null,n.source.applicationVersionId],['3000','external',review.id,null]]);
      const view=(await get(F)).json();assert.deepEqual(view.receiptMatches.byDecision.map((v:V)=>v.remainingCents),['4000','7000']);assert.equal(view.financialEffect,'none');
      const handoff=await withScope(db.pool,n.writer,c=>collectionCashAt(c,n.writer,n.job,day),true);
      assert.deepEqual([handoff.recordedReceiptCents,handoff.nativePreparationReceiptCents,handoff.externallyAppliedToJobCents,handoff.matchedApplicationCents],
        ['17500','0','9000','9000']);
      assert.equal(handoff.receipts.length,1);assert.equal(handoff.receipts[0]!.applications.length,2);
      assert.deepEqual(handoff.matches.map(m=>m.amountCents).sort(),['3000','6000']);
      const restricted={...n.writer,grants:n.writer.grants.filter(g=>g!=='claims:read')};
      const accountingOnly=await withScope(db.pool,restricted,c=>collectionCashAt(c,restricted,n.job,day),true);
      assert.deepEqual(accountingOnly.matches,[]);assert.equal(accountingOnly.recordedReceiptCents,'17500');
    }finally{await app.close();}
  }finally{await db.close();if(old===undefined)delete process.env.ROOF_AR_SHADOW_POSTING;else process.env.ROOF_AR_SHADOW_POSTING=old;}
});
