import type {Pool} from 'pg';
import {createApp} from '../../src/http/app.js';
import type {invoiceHistoryFixture} from './invoice-collection-history.js';
import {sourceEvidence,savedCollectionEvent} from './collection-dispute.js';
export async function holdInvoice(pool:Pool,d:Awaited<ReturnType<typeof invoiceHistoryFixture>>){
 const app=createApp({pool,authenticate:async()=>d.writer}),path='/v1/jobs/'+d.f.job.id+'/collection-disputes';try{
 const e=savedCollectionEvent(await app.inject({method:'POST',url:path,headers:{authorization:'writer','idempotency-key':'invoice-dispute-hold'},
 payload:{action:'open',invoiceSourceId:d.event.id,invoiceSha256:d.verified.sha256,payerIndex:0,amountCents:'1600',disputedDate:d.f.day,reason:'Measurement under review',evidence:sourceEvidence}}));
 savedCollectionEvent(await app.inject({method:'POST',url:path+'/'+e.id,headers:{authorization:'writer','idempotency-key':'invoice-dispute-review-date'},payload:{action:'assign_followup',
 expectedRevision:e.revision,expectedSha256:e.sha256,ownerName:'Collections desk',nextAction:'Review measurement',evidenceRequest:'Confirm measurements',dueDate:d.f.day,reason:null}}));
 return e;
 }finally{await app.close();}
}