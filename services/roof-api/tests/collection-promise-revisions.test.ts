import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {collectionPromiseFixture} from './helpers/collection-promise.js';
import {savedCollectionEvent,sourceEvidence} from './helpers/collection-dispute.js';
import {fileHead} from './helpers/depreciation-file.js';

const revised=(e:Record<string,any>,amount='4500',due='2020-03-08')=>({action:'revise',...fileHead(e),promisedCents:amount,promisedBy:'Carrier billing supervisor',
  promiseDate:'2020-02-20',expectedDate:due,sourceKind:'written',sourceReference:'Corrected written payment agreement',evidence:sourceEvidence,
  reason:'Verified the revised date and amount.\nChanged at the payer’s request.'});
test('amended payment terms retain the original promise, exact predecessor and reason, with the correct outstanding payer and dispute limits',async()=>{
  const f=await collectionPromiseFixture();
  try{
    const direct=savedCollectionEvent(await f.postP('',{...f.offer,promisedCents:'3000'})),linked=savedCollectionEvent(await f.postP('',{...f.linked,promisedCents:'2000'}));
    const path='/'+linked.id,initial=(await f.getP(path)).json();
    assert.deepEqual(initial.revisionCapacity,{payerMaximumCents:'5000',disputeMaximumCents:'5000',maximumCents:'5000',minimumCents:'1',sourceCurrent:true});
    assert.equal((await f.postP(path,revised(linked,'5001'))).statusCode,409);
    const key=randomUUID(),cmd=revised(linked),one=savedCollectionEvent(await f.postP(path,cmd,key));
    assert.deepEqual(one.data.prior,{id:linked.id,revision:1,sha256:linked.sha256});
    let cap=(await f.capacity(0,f.dispute.id)).json();assert.deepEqual([cap.promisedCents,cap.availableCents,cap.dispute.promisedCents,cap.dispute.availableCents],['7500','500','4500','500']);
    const two=savedCollectionEvent(await f.postP(path,{...revised(one,'1000','2020-03-12'),promiseDate:'2020-03-01',reason:'Payer replaced the installment with a smaller amount'}));
    const detail=(await f.getP(path)).json(),p=detail.promise;
    assert.equal(p.original.promisedCents,'2000');assert.equal(p.original.sourceReference,f.linked.sourceReference);assert.equal(p.original.event.sha256,linked.sha256);
    assert.equal(p.current.promisedCents,'1000');assert.equal(p.current.event.sha256,two.sha256);assert.equal(p.current.expectedDate,'2020-03-12');
    assert.deepEqual(p.revisions.items.map((v:Record<string,any>)=>[v.prior.id,v.event.id,v.promisedCents]),[[linked.id,one.id,'4500'],[one.id,two.id,'1000']]);
    assert.equal(p.revisions.items[0].reason,cmd.reason);assert.equal(p.payer.payerName,'Payer A');assert.equal(p.invoice.review.sha256,f.verified.sha256);
    cap=(await f.capacity(0,f.dispute.id)).json();assert.deepEqual([cap.promisedCents,cap.availableCents,cap.dispute.availableCents],['4000','4000','4000']);
    assert.equal((await f.getP('/'+direct.id)).json().promise.current.promisedCents,'3000');assert.equal((await f.get('/'+f.dispute.id)).json().dispute.amountCents,'5000');
    assert.deepEqual((await f.postP(path,cmd,key)).json().event,one);
    const receipt=(await collectionObservationsManifest(f.db.pool,f.writer)).collectionPromiseEvents?.filter(r=>r.event.promiseId===linked.id);
    assert.deepEqual(receipt?.map(r=>r.event.id),[linked.id,one.id,two.id]);
  }finally{await f.close();}
});
test('promise amendments require changed amount or due date, actual dated authority and an active current head, and serialize competing writers',async()=>{
  const f=await collectionPromiseFixture();
  try{
    const p=savedCollectionEvent(await f.postP('',{...f.offer,promisedCents:'2500'})),path='/'+p.id,cmd=revised(p,'2500','2020-02-28');
    assert.equal((await f.postP(path,{...cmd,expectedDate:f.offer.expectedDate})).statusCode,409);
    for(const invalid of [{reason:null},{promiseDate:'2020-01-15'},{expectedDate:'2020-01-01'},{promisedCents:'0'},{promiseDate:'2099-02-01',expectedDate:'2099-03-01'}])
      assert.equal((await f.postP(path,{...cmd,...invalid})).statusCode,400);
    assert.equal((await f.postP(path,cmd,randomUUID(),'reader')).statusCode,403);
    const ran=await Promise.all([f.postP(path,cmd),f.postP(path,{...cmd,expectedDate:'2020-05-08'})]);assert.deepEqual(ran.map(r=>r.statusCode).sort(),[201,409]);
    const a=savedCollectionEvent(ran.find(r=>r.statusCode===201)!),voided=savedCollectionEvent(await f.postP(path,{action:'void',...fileHead(a),reason:'The promised agreement was misfiled',sourceReference:'Customer correction'}));
    assert.equal((await f.postP(path,revised(voided,'1000'))).statusCode,409);const detail=(await f.getP(path)).json();assert.equal(detail.canRevise,false);assert.equal(detail.revisionCapacity,null);
    assert.equal(detail.promise.original.event.id,p.id);assert.equal(detail.promise.revisions.items[0].event.id,a.id);assert.equal((await f.capacity()).json().availableCents,'8000');
  }finally{await f.close();}
});
