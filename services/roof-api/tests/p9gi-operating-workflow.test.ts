import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {invoiceHistoryFixture} from './helpers/invoice-collection-history.js';
import {nativePromise} from './helpers/native-invoice-promise.js';
import {createApp} from '../src/http/app.js';
test('P9GI renegotiated installment retains its original promise and reason',async()=>{
 const db=await setupDatabase();try{
 const d=await invoiceHistoryFixture(db),p=await nativePromise(db.pool,d),app=createApp({pool:db.pool,authenticate:async()=>d.writer});
 try{const url='/v1/jobs/'+d.f.job.id+'/collection-promises/'+p.id;
 const result=await app.inject({method:'POST',url,headers:{authorization:'writer','idempotency-key':'renegotiate-first-installment'},payload:{
 action:'revise',expectedRevision:p.revision,expectedSha256:p.sha256,...p.data.terms,promisedCents:'3500',reason:'Customer requested reduction',sourceReference:'Second conversation'}});
 assert.equal(result.statusCode,201,result.body);const detail=(await app.inject({url,headers:{authorization:'writer'}})).json().promise;
 assert.equal(detail.original.promisedCents,'4000');assert.equal(detail.current.promisedCents,'3500');
 assert.equal(detail.revisions.items[0].reason,'Customer requested reduction');assert.equal(detail.revisions.items[0].prior.sha256,p.sha256);
 }finally{await app.close();}
 }finally{await db.close();}
});