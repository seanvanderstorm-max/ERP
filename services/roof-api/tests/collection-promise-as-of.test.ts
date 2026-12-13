import assert from 'node:assert/strict';
import {test} from 'node:test';
import {proposalHash} from '../src/proposals/presentation.js';
import {calendarDay} from '../src/supplements/package-submissions.js';
import {savedCollectionEvent} from './helpers/collection-dispute.js';
import {collectionPromiseFixture,externalOnJob} from './helpers/collection-promise.js';
import {fileHead} from './helpers/depreciation-file.js';

test('a promise is due on the stated day, overdue the next day, and a later payment preserves earlier snapshots to the cent',async()=>{
  const f=await collectionPromiseFixture();
  try{
    const p=savedCollectionEvent(await f.postP('',f.offer)),P='/'+p.id;
    const read=async(date:string,more='')=>{const r=await f.getP(P+'/as-of?asOfDate='+date+more);assert.equal(r.statusCode,200,r.body);return r.json();};
    const before=(await read('2020-02-27')).report,later=(await read('2020-03-01')).report,notYet=(await read('2020-02-15')).report;
    assert.deepEqual([notYet.status,notYet.promisedCents,notYet.invoice,notYet.remainingCents],['not_yet_promised',null,null,'0']);
    assert.deepEqual([before.status,before.overdueDays,before.remainingCents],['due_today',0,'5000']);
    assert.deepEqual([later.status,later.overdueDays,later.terms.event.id],['overdue',3,p.id]);
    const s=await externalOnJob(f,{receiptDate:'2020-03-02',applicationDate:'2020-03-02'}),key='match-owned-actual-receipt';
    const m=savedCollectionEvent(await f.postP(P,{action:'match_promise_receipt',...fileHead(p),termsSha256:p.sha256,source:s,amountCents:'3000',sourceReference:'Reconciled actual incoming amount'},key));
    const nowOnPast=await read('2020-02-27');assert.equal(nowOnPast.report.sha256,before.sha256);assert.equal(nowOnPast.latest.id,m.id);
    const payment=(await read('2020-03-02')).report;
    assert.deepEqual([payment.status,payment.overdueDays,payment.matchedCents,payment.remainingCents,payment.matches[0].effectiveDate],['overdue',4,'3000','2000','2020-03-02']);
    const recorded=(await read('2020-03-02','&basis=recorded_by_day')).report;
    assert.deepEqual([recorded.status,recorded.terms,recorded.payer,recorded.matchedCents],['not_yet_recorded',null,null,'0']);
    const initial=await read('2020-03-05','&throughRevision=1&throughSha256='+p.sha256);assert.equal(initial.report.matchedCents,'0');assert.equal(initial.through.id,p.id);
    const voided=savedCollectionEvent(await f.postP(P,{action:'void_promise_match',...fileHead(m),matchId:m.id,matchSha256:m.sha256,reason:'Removal of misattribution',sourceReference:'Observed correction'}));
    assert.equal((await read('2020-03-02')).report.sha256,payment.sha256);
    const day=calendarDay(voided.createdAt,'America/Chicago'),today=(await read(day)).report;
    assert.deepEqual([today.status,today.matchedCents,today.remainingCents],['overdue','0','5000']);
    const precise=(await read(day,'&throughRevision='+m.revision+'&throughSha256='+m.sha256)).report;assert.equal(precise.matchedCents,'3000');
    const state=(await f.getP(P)).json();assert.deepEqual(state.today,{asOfDate:day,status:today.status,overdueDays:today.overdueDays});
    const {sha256,...facts}=today;assert.equal(proposalHash(facts),sha256);assert.equal(today.timeZone,'America/Chicago');
  }finally{await f.close();}
});

test('effective renegotiations and their dated matches can be replayed at a pinned revision, with branch-scoped keyset filtering and recorded history',async()=>{
  const f=await collectionPromiseFixture();
  try{
    const p=savedCollectionEvent(await f.postP('',{...f.offer,promisedCents:'2000'})),P='/'+p.id;
    const other=savedCollectionEvent(await f.postP('',{...f.offer,payerIndex:1,promisedCents:'1000',expectedDate:'2020-03-08'}));
    const earlier=(await f.getP(P+'/as-of?asOfDate=2020-03-07')).json();
    const r=savedCollectionEvent(await f.postP(P,{action:'revise',...fileHead(p),promiseDate:'2020-03-04',expectedDate:'2020-03-09',promisedCents:'3000',
      promisedBy:'Carrier desk B',sourceKind:'conversation',sourceReference:'Dated renegotiation',reason:'Revised installment date and principal',evidence:null}));
    const s=await externalOnJob(f,{receiptDate:'2020-02-20',applicationDate:'2020-02-21'});
    const m=savedCollectionEvent(await f.postP(P,{action:'match_promise_receipt',...fileHead(r),termsSha256:r.sha256,source:s,amountCents:'3000',sourceReference:'Applied to the revised promise'}));
    const mar3=(await f.getP(P+'/as-of?asOfDate=2020-03-03')).json().report,mar4=(await f.getP(P+'/as-of?asOfDate=2020-03-04')).json().report;
    assert.deepEqual([mar3.terms.event.id,mar3.status,mar3.promisedCents,mar3.matchedCents],[p.id,'overdue','2000','0']);
    assert.deepEqual([mar4.terms.event.id,mar4.status,mar4.promisedCents,mar4.matchedCents,mar4.matches[0].applicationDate,mar4.matches[0].effectiveDate],[r.id,'fulfilled','3000','3000','2020-02-21','2020-03-04']);
    const reproduced=(await f.getP(P+'/as-of?asOfDate=2020-03-07&throughRevision='+earlier.through.revision+'&throughSha256='+earlier.through.sha256)).json();
    assert.equal(reproduced.report.sha256,earlier.report.sha256);assert.equal(reproduced.latest.id,m.id);assert.equal(reproduced.report.status,'overdue');
    const first=(await f.getP('/as-of?asOfDate=2020-03-08&status=all&limit=1')).json(),second=(await f.getP('/as-of?asOfDate=2020-03-08&status=all&limit=1&afterId='+first.nextAfterId)).json();
    assert.deepEqual(new Set([first.items[0].report.promiseId,second.items[0].report.promiseId]),new Set([p.id,other.id]));assert.equal(second.nextAfterId,null);
    const due=(await f.getP('/as-of?asOfDate=2020-03-08&status=due_today')).json();assert.deepEqual(due.items.map((v:Record<string,any>)=>v.report.promiseId),[other.id]);
    const missing=(await f.getP('/as-of?asOfDate=2020-03-08&basis=recorded_by_day&status=not_yet_recorded')).json();assert.equal(missing.items.length,2);
    assert.equal((await f.getP('/as-of?asOfDate=9999-02-01')).statusCode,400);
    assert.equal((await f.getP(P+'/as-of?throughRevision=1')).statusCode,400);
    assert.equal((await f.getP(P+'/as-of?throughRevision=1&throughSha256='+other.sha256)).statusCode,409);
    assert.ok([403,404].includes((await f.getP('/as-of','offsite')).statusCode));
  }finally{await f.close();}
});
