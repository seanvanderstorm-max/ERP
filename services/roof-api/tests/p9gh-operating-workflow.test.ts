import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {invoiceHistoryFixture} from './helpers/invoice-collection-history.js';
import {createApp} from '../src/http/app.js';
test('P9GH promise retains originating collector amount due date and reviewed invoice',async()=>{
 const db=await setupDatabase();try{
 const {f,event,verified,writer}=await invoiceHistoryFixture(db),app=createApp({pool:db.pool,authenticate:async()=>writer});
 try{const result=await app.inject({method:'POST',url:'/v1/jobs/'+f.job.id+'/collection-promises',headers:{authorization:'writer','idempotency-key':'invoice-promise-check'},payload:{
 action:'record',invoiceSourceId:event.id,invoiceSha256:verified.sha256,payerIndex:0,disputeId:null,promisedBy:'Customer',
 promisedCents:'4000',promiseDate:f.day,expectedDate:f.day,sourceKind:'conversation',sourceReference:'Phone confirmation',evidence:null}});
 assert.equal(result.statusCode,201,result.body);const v=result.json().event;assert.equal(v.actor,writer.subject);assert.equal(v.data.terms.expectedDate,f.day);
 assert.equal(v.data.terms.promisedCents,'4000');assert.equal(v.data.invoice.sourceId,event.id);
 }finally{await app.close();}
 }finally{await db.close();}
});