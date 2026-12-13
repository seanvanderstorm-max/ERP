import assert from 'node:assert/strict';
import {test} from 'node:test';
import {collectionPromiseFixture,externalOnJob} from './helpers/collection-promise.js';
import {savedCollectionEvent,sourceEvidence} from './helpers/collection-dispute.js';
import {fileHead} from './helpers/depreciation-file.js';
type V=Record<string,any>;
async function fixture(){
  const f=await collectionPromiseFixture();
  try{
    const assignment=savedCollectionEvent(await f.post('/'+f.dispute.id,{action:'assign_followup',...fileHead(f.dispute),ownerName:'West desk',
      nextAction:'Obtain a written answer',evidenceRequest:'Invoice explanation',dueDate:'2020-02-27',reason:null}));
    const linked=savedCollectionEvent(await f.postP('',{...f.linked,expectedDate:'2020-02-27',promisedCents:'4100'}));
    const direct=savedCollectionEvent(await f.postP('',{...f.offer,payerIndex:1,promisedBy:'Actual homeowner',expectedDate:'2020-02-28',promisedCents:'3000'}));
    const read=(q='',actor='reader',branch=f.job.branchId)=>f.app.inject({url:'/v1/collections/follow-up-queue?branchId='+branch+q,headers:{authorization:actor}});
    return {...f,assignment,linkedEvent:linked,direct,read};
  }catch(e){await f.close();throw e;}
}
test('a branch queue orders current actions by date and stable source, binds cursors to filters and opens the verified uninsured job sources',async()=>{
  const f=await fixture();
  try{
    const q='&asOfDate=2020-02-28',result=await f.read(q);assert.equal(result.statusCode,200,result.body);const report=result.json();
    assert.deepEqual(report.availableKinds,['dispute','promise']);assert.equal(report.financialEffect,'none');
    assert.deepEqual(report.items.map((r:V)=>[r.kind,r.recordId,r.source.id,r.ownerName,r.dueDate,r.daysOverdue,r.amountCents]),[
      ['dispute',f.dispute.id,f.assignment.id,'West desk','2020-02-27',1,'5000'],
      ['promise',f.linkedEvent.id,f.linkedEvent.id,'West desk','2020-02-27',1,'4100'],
      ['promise',f.direct.id,f.direct.id,null,'2020-02-28',0,'3000']]);
    for(const row of report.items){
      assert.equal(row.actionId,row.recordId);assert.equal(row.claimId,null);assert.equal(row.jobNumber,'UNINSURED-1');
      const original=await f.app.inject({url:row.apiPath,headers:{authorization:'reader'}});
      assert.equal(original.statusCode,200,original.body);assert.ok(original.json().events.some((e:V)=>e.sha256===row.source.sha256));
    }
    const first=(await f.read(q+'&limit=1')).json(),second=(await f.read(q+'&limit=1&after='+first.nextCursor)).json(),
      third=(await f.read(q+'&limit=1&after='+second.nextCursor)).json();assert.deepEqual([...first.items,...second.items,...third.items],report.items);assert.equal(third.nextCursor,null);
    assert.equal((await f.read(q+'&kind=promise&after='+first.nextCursor)).statusCode,400);
    assert.deepEqual((await f.read(q+'&owner=WeSt&status=overdue')).json().items.map((r:V)=>r.recordId),[f.dispute.id,f.linkedEvent.id]);
    assert.deepEqual((await f.read(q+'&kind=promise&status=due_today')).json().items.map((r:V)=>r.recordId),[f.direct.id]);
    assert.equal((await f.read('&asOfDate=2020-02-26&status=upcoming')).json().items.length,3);
    assert.equal((await f.read('&asOfDate=2099-01-01')).json().items.length,3);
    for(const extra of ['&asOfDate=2023-02-29','&limit=101','&status=unknown','&after=%3Cbad%3E'])assert.equal((await f.read(extra)).statusCode,400);
    assert.equal((await f.read(q+'&kind=mortgage_case')).statusCode,403);assert.equal((await f.read(q,'offsite')).statusCode,403);
    const other=f.actors.offsite!.branchIds[0]!;assert.deepEqual((await f.read(q,'offsite',other)).json().items,[]);
    assert.equal((await f.read(q+'&after='+first.nextCursor,'offsite',other)).statusCode,400);
  }finally{await f.close();}
});
test('a changed assignment replaces its old action; resolved disputes, canceled promises and fulfilled promises leave the current queue',async()=>{
  const f=await fixture();
  try{
    const q='&status=all',change=savedCollectionEvent(await f.post('/'+f.dispute.id,{action:'assign_followup',...fileHead(f.assignment),ownerName:'New desk',
      nextAction:'Obtain revised terms',evidenceRequest:'Updated scopes',dueDate:'2020-03-05',reason:'Ownership changed'}));
    const d=(await f.read(q+'&owner=New')).json();assert.equal(d.items.find((r:V)=>r.kind==='dispute').source.id,change.id);assert.equal(d.items.length,2);
    const settled=savedCollectionEvent(await f.post('/'+f.dispute.id,{action:'record_resolution',...fileHead(change),amountCents:'5000',disposition:'clarified',
      reason:'Payer withdrew their dispute.',resolvedDate:'2020-03-06',sourceReference:'Dated letter',evidence:sourceEvidence}));
    assert.equal(settled.action,'record_resolution');assert.deepEqual((await f.read(q+'&kind=dispute')).json().items,[]);
    savedCollectionEvent(await f.postP('/'+f.direct.id,{action:'void',...fileHead(f.direct),reason:'Recorded against wrong payer',sourceReference:'Written correction'}));
    const source=await externalOnJob(f);
    savedCollectionEvent(await f.postP('/'+f.linkedEvent.id,{action:'match_promise_receipt',...fileHead(f.linkedEvent),termsSha256:f.linkedEvent.sha256,source,amountCents:'4100',sourceReference:'Confirmed external application'}));
    assert.deepEqual((await f.read(q)).json().items,[]);
    assert.equal((await f.getP('/'+f.linkedEvent.id+'/as-of?asOfDate=2020-03-06')).json().report.status,'fulfilled');
  }finally{await f.close();}
});
