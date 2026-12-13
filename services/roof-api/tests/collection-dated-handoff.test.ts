import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {proposalHash} from '../src/proposals/presentation.js';
import {withScope} from '../src/db/scope.js';
import {collectionPromiseFixture,externalOnJob} from './helpers/collection-promise.js';
import {savedCollectionEvent as saved,sourceEvidence as evidence} from './helpers/collection-dispute.js';
import {fileHead} from './helpers/depreciation-file.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';
import {mortgageCheckFixture} from './helpers/mortgage-case.js';
type V=Record<string,any>;
const path=(job:V)=>'/v1/jobs/'+job.id+'/collections-handoff';
const flags=(sections:V)=>Object.fromEntries(Object.entries(sections).map(([k,v])=>[k,v?'include':'omit']));
test('a fully superseded check retains its gross evidence while only the independent replacement remains available and open',async()=>{
  const f=await mortgageCheckFixture();
  try{
    const opened=saved(await f.post(f.C,f.command(f.check))),stop=saved(await f.post(f.C,{action:'record_check_stop',...fileHead(opened),
      checkRevision:f.check.revision,checkSha256:f.check.sha256,stopDate:f.day,reason:'Original stopped by issuer',evidence}));
    const replacement=saved(await f.post(f.H,{...f.register,checkReference:'REPLACEMENT'}));
    saved(await f.post(f.C,{action:'link_replacement_check',...fileHead(stop),stopSha256:stop.sha256,replacementCheckId:replacement.id,
      replacementRevision:replacement.revision,replacementSha256:replacement.sha256,sourceReference:'Issuer replacement advice'}));
    const result=await f.app.inject({url:path(f.job),headers:{authorization:'writer'}});assert.equal(result.statusCode,200,result.body);
    const r=result.json().report;
    assert.deepEqual([r.observedFunds.grossHeldCents,r.observedFunds.supersededCents,r.observedFunds.availableCents,r.observedFunds.netObservedHeldCents],
      ['24000','12000','12000','12000']);
    assert.deepEqual(r.cases.map((v:V)=>v.recordId),[replacement.id]);
    const old=r.observedFundSources.find((v:V)=>v.checkId===f.check.id);
    assert.equal(old.registration.sha256,f.check.sha256);assert.equal(old.replacement.source.sha256,replacement.sha256);
    assert.equal(old.availableCents,'0');assert.equal(old.supersededCents,'12000');
  }finally{await f.close();}
});
test('an uninsured job separates an observed book receipt, its amount applied to the job, and the portion matched to a promise; restricted sections omit the accounting sources',async()=>{
  const f=await collectionPromiseFixture();
  try{
    const P=path(f.job),get=(q='',actor='writer')=>f.app.inject({url:P+q,headers:{authorization:actor}});
    const promise=saved(await f.postP('',f.offer)),source=await externalOnJob(f);
    const matched=saved(await f.postP('/'+promise.id,{action:'match_promise_receipt',...fileHead(promise),termsSha256:promise.sha256,source,amountCents:'1700',sourceReference:'Applied from ledger'}));
    const result=await get();assert.equal(result.statusCode,200,result.body);const report=result.json().report;
    assert.deepEqual(report.sections,{claims:false,billing:true,cash:true,documents:true});assert.equal(report.observedFunds,null);
    assert.deepEqual(report.cases.map((x:V)=>[x.kind,x.amountCents]),[['dispute','5000'],['promise','3300']]);
    assert.deepEqual([report.cash.recordedReceiptCents,report.cash.externallyAppliedToJobCents,report.cash.matchedApplicationCents],['8500','7000','1700']);
    assert.ok(report.cases[1].evidence.some((e:V)=>e.event.sha256===matched.sha256));assert.equal(result.json().canExport,false);
    assert.equal(report.cash.nativePreparationReceiptCents,'0');
    const bare=(await get('','reader')).json().report;assert.equal(bare.cash,null);assert.equal(bare.observedFunds,null);
    assert.ok(!JSON.stringify(bare).includes(source.reviewSha256));assert.ok(!bare.cases[1].evidence.some((e:V)=>e.action==='match_promise_receipt'));
    assert.equal((await get('?cash=include','reader')).statusCode,403);assert.equal((await get('?claims=include')).statusCode,403);
    assert.ok([403,404].includes((await get('','offsite')).statusCode));assert.equal((await get('?asOfDate=2099-12-30')).statusCode,400);
    assert.ok((await get('?asOfDate=2020-03-01')).json().report.cases.length===0);
  }finally{await f.close();}
});
test('Chicago knowledge cutoff replays original source amounts and evidence after a later reported release, return correction and independent export',async t=>{
  const f=await manualClaimFixture({collections:true,collectionExport:true,lossDate:'2020-01-01'});
  try{
    const P=path(f.job),get=(q:string,who='writer')=>f.app.inject({url:P+'?asOfDate='+q,headers:{authorization:who}}),
      download=(r:V,who='writer',alter:V={})=>f.app.inject({method:'POST',url:P+'/export',headers:{authorization:who},payload:{asOfDate:r.asOfDate,...flags(r.sections),expectedSha256:r.sha256,...alter}});
    const at=(d:string)=>new Date(d+'Z').valueOf();t.mock.timers.enable({apis:['Date'],now:at('2025-06-03T02:10:00')});
    const H='/held-checks',claimSha256=(await f.get(H)).json().claimSha256;
    const check=saved(await f.post(H,{claimSha256,kind:'joint_check',checkReference:'CHECK-12',checkDate:'2025-06-01',faceCents:'17000',holder:'Lender',sourceReference:'Actual check image'}));
    const historical=(await get('2025-06-02')).json().report;assert.deepEqual(historical.observedFunds,{grossHeldCents:'17000',releasedCents:'0',availableCents:'17000',
      disputedCents:'0',supersededCents:'0',returnedHeldCents:'0',netObservedHeldCents:'17000'});
    assert.equal(historical.cases[0].source.id,check.id);assert.equal((await get('2025-06-01')).json().report.observedFunds.grossHeldCents,'0');
    t.mock.timers.setTime(at('2025-06-03T20:00:00'));
    const r=saved(await f.post(H+'/'+check.id+'/releases',{claimSha256,...fileHead(check),releaseReference:'LENDER-R1',sourceReference:'June lender statement',releaseDate:'2025-06-02',amountCents:'4000'}));
    const C=H+'/'+check.id+'/returns',returned=saved(await f.post(C,{action:'record_return',expectedRevision:0,expectedSha256:null,checkRevision:r.revision,checkSha256:r.sha256,
      returnDate:'2025-06-03',returnedBy:'Bank office',reason:'Payment returned',sourceReference:'Bank notice 3',evidence}));
    const j3=(await get('2025-06-03')).json().report;assert.deepEqual([j3.observedFunds.grossHeldCents,j3.observedFunds.availableCents,j3.observedFunds.returnedHeldCents,j3.observedFunds.releasedCents],['13000','0','13000','4000']);
    assert.equal(j3.cases[0].status,'returned');assert.deepEqual(j3.cases[0].evidence.map((e:V)=>e.event.id).sort(),[check.id,r.id,returned.id].sort());
    assert.deepEqual((await get('2025-06-02')).json().report,historical);
    const smaller=(await get('2025-06-03','reader')).json().report;assert.deepEqual(smaller.sections,{claims:true,cash:false,billing:false,documents:false});
    assert.equal((await download(j3,'reader')).statusCode,403);
    const file=await download(smaller);assert.equal(file.statusCode,200,file.body);assert.deepEqual(file.json(),smaller);
    assert.equal(file.headers['x-content-sha256'],createHash('sha256').update(file.rawPayload).digest('hex'));
    const {sha256,...facts}=file.json();assert.equal(sha256,proposalHash(facts));
    const audit=await withScope(f.db.owner,f.writer,async c=>(await c.query('SELECT * FROM roof_ops.collection_handoff_export_audit WHERE export_id=$1',[file.headers['x-export-id']])).rows[0],true);
    assert.deepEqual([audit.job_id,audit.member_id,audit.case_count,audit.content_sha256],[f.job.id,f.writer.subject,1,file.headers['x-content-sha256']]);
    assert.equal((await download(smaller,'writer',{cash:'include',billing:'include'})).statusCode,409);
    saved(await f.post(C,{action:'void_return',...fileHead(returned),returnSha256:returned.sha256,reason:'Notice named the other check',sourceReference:'Bank notice correction',evidence}));
    assert.equal((await download(j3)).statusCode,409);assert.deepEqual((await download(historical)).json(),historical);
    assert.equal((await get('2025-06-03')).json().report.observedFunds.availableCents,'13000');
    assert.equal((await f.get(H+'/'+check.id)).json().latest.remainingCents,'13000');
  }finally{t.mock.timers.reset();await f.close();}
});
