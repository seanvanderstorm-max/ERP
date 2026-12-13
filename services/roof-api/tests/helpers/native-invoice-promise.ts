import type {Pool} from 'pg';
import {createApp} from '../../src/http/app.js';
import type {invoiceHistoryFixture} from './invoice-collection-history.js';
export async function nativePromise(pool:Pool,d:Awaited<ReturnType<typeof invoiceHistoryFixture>>){
 const app=createApp({pool,authenticate:async()=>d.writer});try{
  const r=await app.inject({method:'POST',url:'/v1/jobs/'+d.f.job.id+'/collection-promises',headers:{authorization:'writer','idempotency-key':'native-invoice-promise'},
   payload:{action:'record',invoiceSourceId:d.event.id,invoiceSha256:d.verified.sha256,payerIndex:0,disputeId:null,promisedBy:'Morgan',promisedCents:'4000',
     promiseDate:d.f.day,expectedDate:d.f.day,sourceKind:'conversation',sourceReference:'Customer call',evidence:null}});
  if(r.statusCode!==201)throw Error(r.body);return r.json().event;
 }finally{await app.close();}
}