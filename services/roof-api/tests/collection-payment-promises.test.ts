import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {withScope} from '../src/db/scope.js';
import {uploadDocument} from '../src/documents/service.js';
import {collectionPromiseFixture} from './helpers/collection-promise.js';
import {reviewInvoice,savedCollectionEvent} from './helpers/collection-dispute.js';
import {fileHead} from './helpers/depreciation-file.js';

test('ordinary and dispute-linked promises retain the named promisor and dates, and share one invoice-payer limit without reducing the disputed or receivable balance',async()=>{
  const f=await collectionPromiseFixture();
  try{
    const choice=(await f.getP('/eligible-disputes?invoiceSourceId='+f.record.id+'&payerIndex=0')).json();assert.deepEqual(choice.items.map((d:Record<string,any>)=>d.disputeId),[f.dispute.id]);
    const key=randomUUID(),a=savedCollectionEvent(await f.postP('',{...f.offer,promisedCents:'3000'},key)),b=savedCollectionEvent(await f.postP('',f.linked));
    assert.deepEqual((await f.postP('',{...f.offer,promisedCents:'3000'},key)).json().event,a);assert.equal(a.data.dispute,null);
    const peek=(await f.getP('/'+a.id)).json(),linked=(await f.getP('/'+b.id)).json();
    assert.equal(peek.promise.current.promisedBy,f.offer.promisedBy);assert.equal(peek.promise.current.sourceKind,'conversation');assert.deepEqual(peek.promise.current,peek.promise.original);
    assert.equal(peek.promise.current.evidence,null);assert.equal(peek.promise.current.actor,f.actors.writer!.subject);
    assert.equal(linked.promise.dispute.event.sha256,f.dispute.sha256);assert.equal(linked.promise.invoice.review.sha256,f.verified.sha256);
    const cap=(await f.capacity(0,f.dispute.id)).json();assert.deepEqual([cap.promisedCents,cap.availableCents,cap.dispute.promisedCents,cap.dispute.availableCents,cap.canRecord],['8000','0','5000','0',false]);
    assert.equal((await f.postP('',{...f.offer,promisedCents:'1'})).statusCode,409);assert.equal((await f.capacity(1)).json().availableCents,'8000');
    const before=(await f.get('/invoices/'+f.record.id)).json().item;
    assert.deepEqual(before.portionBalances.map((p:Record<string,any>)=>[p.disputedCents,p.outstandingCents]),[['5000','8000'],['0','8000']]);
    assert.equal((await f.get('/'+f.dispute.id)).json().canVoid,false);
    const undoDispute={action:'void',...fileHead(f.dispute),reason:'Wrong dispute',sourceReference:'Controller review'};
    assert.equal((await f.post('/'+f.dispute.id,undoDispute)).statusCode,409);
    const undo=savedCollectionEvent(await f.postP('/'+b.id,{action:'void',...fileHead(b),reason:'Source withdrew the promise observation',sourceReference:'Correcting carrier note'}));
    assert.equal((await f.getP('/'+b.id)).json().promise.voided.event.id,undo.id);
    assert.equal((await f.capacity()).json().availableCents,'5000');assert.equal((await f.get('/'+f.dispute.id)).json().canVoid,true);
    savedCollectionEvent(await f.post('/'+f.dispute.id,undoDispute));
    assert.equal((await f.post('/invoices/'+f.record.id,reviewInvoice(f.verified,'void'))).statusCode,409);
    assert.deepEqual((await f.getP('/eligible-disputes?invoiceSourceId='+f.record.id+'&payerIndex=0')).json().items,[]);
    assert.equal((await f.getP('/'+b.id)).json().promise.original.sourceKind,'written');assert.equal((await f.getP('/'+a.id)).json().promise.financialEffect,'none');
    const manifest=await collectionObservationsManifest(f.db.pool,f.writer);
    assert.deepEqual(new Set(manifest.collectionPromiseEvents?.map(r=>r.event.id)),new Set([a.id,b.id,undo.id]));
    const rows=await withScope(f.db.pool,f.writer,c=>c.query('SELECT invoice_review_id,dispute_open_id FROM roof_ops.collection_promise_event WHERE id=$1',[b.id]),true);
    assert.deepEqual(rows.rows,[{invoice_review_id:f.verified.id,dispute_open_id:f.dispute.id}]);
  }finally{await f.close();}
});
test('promise intake accepts an entirely undisputed payer, checks original dates and source evidence, and serializes competing commitments',async()=>{
  const f=await collectionPromiseFixture();
  try{
    const doc=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'written-promise.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nPromise evidence\n%%EOF\n')},
      {scanner:{name:'checked',scan:async()=>'clean' as const}})).result;
    const proof={kind:'job_document',documentId:doc.document.id,versionId:doc.version.id,sha256:doc.version.sha256};
    for(const invalid of [{promisedCents:'0'},{promisedCents:'5.01'},{promisedBy:''},{expectedDate:'2020-02-01'},{promiseDate:'1999-01-01'},
      {sourceKind:'guessed'},{sourceReference:''},{promiseDate:'2099-03-02',expectedDate:'2099-03-02'}])assert.equal((await f.postP('',{...f.offer,...invalid})).statusCode,400);
    assert.equal((await f.postP('',{...f.linked,payerIndex:1})).statusCode,409);assert.equal((await f.postP('',{...f.linked,promisedCents:'5001'})).statusCode,409);
    assert.equal((await f.postP('',f.offer,randomUUID(),'reader')).statusCode,403);assert.ok([403,404].includes((await f.getP('','offsite')).statusCode));
    const direct={...f.offer,payerIndex:1,promisedBy:'Homeowner',sourceKind:'written',promisedCents:'6500',evidence:proof};
    const ran=await Promise.all([f.postP('',direct),f.postP('',{...direct,promisedCents:'6000'})]);assert.deepEqual(ran.map(r=>r.statusCode).sort(),[201,409]);
    const d=savedCollectionEvent(ran.find(r=>r.statusCode===201)!),detail=(await f.getP('/'+d.id)).json();
    assert.equal(detail.promise.dispute,null);assert.equal(detail.promise.payer.payerRole,'homeowner');assert.deepEqual(detail.promise.original.evidence,proof);
    assert.equal((await f.capacity(0)).json().availableCents,'8000');
    const second=savedCollectionEvent(await f.postP('',{...f.offer,promisedCents:'1'}));
    const one=(await f.getP('?limit=1')).json(),two=(await f.getP('?limit=1&afterId='+one.nextAfterId)).json();assert.deepEqual(new Set([one.items[0].promiseId,two.items[0].promiseId]),new Set([d.id,second.id]));
    assert.equal((await f.getP('/'+d.id,'reader')).json().canVoid,false);assert.equal((await f.get('/'+f.dispute.id)).json().dispute.amountCents,'5000');
  }finally{await f.close();}
});
