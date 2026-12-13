import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {collectionPromiseFixture} from './helpers/collection-promise.js';
import {savedCollectionEvent,sourceEvidence} from './helpers/collection-dispute.js';
import {fileHead} from './helpers/depreciation-file.js';
type V=Record<string,any>;
function resolve(head:V,cents:string){return {action:'record_resolution',...fileHead(head),amountCents:cents,resolvedDate:'2020-03-01',disposition:'payer_accepts_charges',
  reason:'Payer accepted the roof repair charge.\nStaff checked the correspondence.',sourceReference:'Original written agreement',evidence:sourceEvidence};}
function reopen(head:V,resolution:V,amount:string){return {action:'reopen_resolution',...fileHead(head),resolutionId:resolution.id,resolutionSha256:resolution.sha256,
  amountCents:amount,reopenedDate:'2020-04-01',reason:'Carrier questioned part of its earlier acceptance',sourceReference:'Carrier follow-up letter',evidence:sourceEvidence};}
test('partial and complete resolutions free only the disputed payer amount; a later reopening consumes available capacity and preserves the exact previous decision',async()=>{
  const f=await collectionPromiseFixture(),path='/'+f.dispute.id;
  try{
    const key=randomUUID(),one=savedCollectionEvent(await f.post(path,resolve(f.dispute,'3000'),key)),two=savedCollectionEvent(await f.post(path,{...resolve(one,'2000'),disposition:'clarified'}));
    const detail=async()=>(await f.get(path)).json(),capacity=async()=>(await f.get('/invoices/'+f.record.id)).json().item.portionBalances;
    let d=await detail();assert.deepEqual([d.dispute.status,d.dispute.amountCents,d.resolution.resolvedCents,d.resolution.remainingCents,d.reopenAvailableCents],['resolved','5000','5000','0','5000']);
    assert.deepEqual((await capacity()).map((b:V)=>[b.disputedCents,b.outstandingCents]),[['0','8000'],['0','8000']]);
    const competing=savedCollectionEvent(await f.post('',{...f.opening,amountCents:'7000'}));
    d=await detail();assert.equal(d.reopenAvailableCents,'1000');assert.equal(d.canResolve,false);assert.equal(d.canReopen,true);
    assert.equal((await f.post(path,reopen(two,one,'1001'))).statusCode,409);
    const reopened=savedCollectionEvent(await f.post(path,reopen(two,one,'1000')));
    d=await detail();assert.deepEqual([d.dispute.status,d.resolution.resolvedCents,d.resolution.remainingCents,d.reopenAvailableCents],['open','4000','1000','0']);
    assert.deepEqual(d.resolution.items.map((r:V)=>[r.resolutionId,r.reopenedCents,r.remainingResolvedCents]),[[one.id,'1000','2000'],[two.id,'0','2000']]);
    assert.equal(d.resolution.items[0].reopenings[0].event.id,reopened.id);
    assert.deepEqual((await capacity()).map((b:V)=>[b.disputedCents,b.availableCents]),[['8000','0'],['0','8000']]);
    savedCollectionEvent(await f.post('/'+competing.id,{...resolve(competing,'2500'),disposition:'company_concession'}));
    assert.equal((await detail()).reopenAvailableCents,'2500');
    assert.equal((await f.post(path,reopen(reopened,one,'2001'))).statusCode,409);
    const exact=savedCollectionEvent(await f.post(path,reopen(reopened,one,'2000')));
    d=await detail();assert.equal(d.resolution.items[0].remainingResolvedCents,'0');assert.equal(d.resolution.items[1].remainingResolvedCents,'2000');
    assert.deepEqual((await f.post(path,resolve(f.dispute,'3000'),key)).json().event,one);assert.equal(d.dispute.financialEffect,'none');assert.equal(d.dispute.invoice.review.sha256,f.verified.sha256);
    const m=await collectionObservationsManifest(f.db.pool,f.writer);assert.deepEqual(m.collectionDisputeEvents?.filter(r=>r.event.disputeId===f.dispute.id).map(r=>r.event.id),[f.dispute.id,one.id,two.id,reopened.id,exact.id]);
  }finally{await f.close();}
});
test('existing promises survive an observed dispute resolution and concurrent or unsupported case changes cannot consume the same payer cents',async()=>{
  const f=await collectionPromiseFixture(),path='/'+f.dispute.id;
  try{
    const p=savedCollectionEvent(await f.postP('',{...f.linked,promisedCents:'4500'}));
    const cmd=resolve(f.dispute,'3000');
    for(const changes of [{resolvedDate:'2019-01-01'},{resolvedDate:'2099-01-01'},{reason:''},{evidence:null},{disposition:'ledger_writeoff'}])
      assert.equal((await f.post(path,{...cmd,...changes})).statusCode,400);
    assert.equal((await f.post(path,resolve(f.dispute,'5001'))).statusCode,409);assert.equal((await f.post(path,cmd,randomUUID(),'reader')).statusCode,403);
    const ran=await Promise.all([f.post(path,cmd),f.post(path,cmd)]);assert.deepEqual(ran.map(r=>r.statusCode).sort(),[201,409]);
    const partial=savedCollectionEvent(ran.find(r=>r.statusCode===201)!);
    const cap=(await f.capacity(0,f.dispute.id)).json();assert.deepEqual([cap.availableCents,cap.dispute.amountCents,cap.dispute.remainingDisputedCents,cap.dispute.promisedCents,cap.dispute.availableCents],['3500','5000','2000','4500','0']);
    assert.equal((await f.postP('',{...f.linked,promisedCents:'1'})).statusCode,409);
    assert.equal((await f.getP('/'+p.id)).json().revisionCapacity.maximumCents,'4500');
    const complete=savedCollectionEvent(await f.post(path,resolve(partial,'2000')));assert.equal((await f.getP('/'+p.id)).json().promise.status,'active');
    assert.deepEqual((await f.getP('/eligible-disputes?invoiceSourceId='+f.record.id+'&payerIndex=0')).json().items,[]);
    assert.equal((await f.post(path,{...reopen(complete,partial,'500'),resolutionSha256:complete.sha256})).statusCode,409);
    assert.equal((await f.post(path,{...reopen(complete,partial,'500'),reopenedDate:'2020-02-26'})).statusCode,400);
    savedCollectionEvent(await f.post(path,reopen(complete,partial,'500')));const elig=(await f.getP('/eligible-disputes?invoiceSourceId='+f.record.id+'&payerIndex=0')).json();
    assert.equal(elig.items[0].disputeId,f.dispute.id);assert.equal(elig.items[0].resolution.remainingCents,'500');
    assert.equal((await f.get(path,'reader')).json().canReopen,false);
  }finally{await f.close();}
});
