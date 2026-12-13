import type {Pool} from 'pg';
import assert from 'node:assert/strict';
import {cashFixture as planFixture,cashPin} from './cash-planning-fixture.js';
import {cashFixture as ledgerFixture} from './cash-fixture.js';
export async function receiptReviewFixture(db:{owner:Pool;pool:Pool;close:()=>Promise<void>}){
 const f=await planFixture(db);
 try{
 const opening=await f.active(),previous=process.env.ROOF_AR_SHADOW_POSTING;
 process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';
 const native=await ledgerFixture(db,[],'2026-01-07').finally(()=>{if(previous===undefined)delete process.env.ROOF_AR_SHADOW_POSTING;else process.env.ROOF_AR_SHADOW_POSTING=previous;});
 const options=await f.get('/v1/cash-forecasts/sources?kind=invoice&jobId='+native.job.id);
 assert.equal(options.statusCode,200,options.body);
 const invoice=options.json().items.find((v:any)=>v.id===native.invoice.id);
 let head=await f.saveCash('plan_invoice_receipt',{invoice:invoice.pin,date:native.day,confidence:'expected'},opening);
 const path='/v1/cash-forecasts/'+head.planId,read=async()=>(await f.get(path)).json();
 const line=(await read()).plan.lines[0];head=await f.saveCash('split_invoice_payers',{line:{id:line.id,revision:line.revision,sha256:line.sha256},carrierCents:'30000',carrierDate:'2026-01-08',homeownerDate:'2026-01-13',reason:'Two dated payer promises for the job'},head);
 const prepare=await f.saveCash('prepare_forecast_snapshot',{label:'Original January receipts',reason:'Freeze before recording the receipt'},head);
 head=await f.saveCash('approve_forecast_snapshot',{snapshot:cashPin(prepare),reason:'Independently checked both invoice shares'},prepare,'reviewer');
 const policy=await native.preparePolicy();const receipt=(await native.createCash('receipt',{...native.receiptData(policy,'CARRIER-PAID','12000'),payer:{role:'carrier',name:'Synthetic carrier',fundsStage:'reported_deposited'}})).result.record;
 const paid=await native.acceptCash(receipt.id);const application=(await native.createCash('application',native.applicationData(policy,{id:receipt.id,versionId:paid.result.versionId},'INV-ALLOC','12000'))).result.record;
 await native.acceptCash(application.id);return {...f,head,native,invoice,read,application,receipt};
 }catch(e){await f.close();throw e;}
}