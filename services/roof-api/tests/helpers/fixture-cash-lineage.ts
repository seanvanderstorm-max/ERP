import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {billingCommand} from '../../src/billing/service.js';
import {payableCommand} from '../../src/payables/service.js';
import {withScope} from '../../src/db/scope.js';
import {uploadDocument} from '../../src/documents/service.js';
import {receiptPng,receiptScanner} from './material-receipt-fixture.js';
import {cashFixture,cashPath,cashPin} from './cash-planning-fixture.js';
import {forecastPromise} from './fixture-cash-promise.js';
import {approveCashSnapshot} from './fixture-cash-close.js';
import {forecastBillFixture} from './fixture-cash-bill.js';
import type {V} from '../../src/cash-forecasts/model.js';

export async function verifyCashLineageCase(){
 for(const kind of ['invoice','bill'] as const){
  const f=await cashFixture();try{
   let job:string,day:string,record:V,correct:()=>Promise<void>;
   if(kind==='invoice'){
     const a=await forecastPromise(f,'2026-01-05');job=a.jobId;day=a.day;record=a.invoice;
     correct=async()=>{await billingCommand(f.db.pool,a.f.writer,'revise',{reason:'Correct a documented due date'},randomUUID(),record.id,record.revision);
       await billingCommand(f.db.pool,a.f.writer,'update',{data:{...record.data,dueDate:'2026-01-12'}},randomUUID(),record.id,record.revision+1);
       await a.f.acceptBilling(record.id,record.revision+2,randomUUID());};
   }else{
     const a=await forecastBillFixture(f.db,'2026-01-05');job=a.jobId;day=a.day;record=(await a.prepareBill()).bill;
     correct=async()=>{await payableCommand(f.db.pool,a.p.writer,'revise',{reason:'Confirm a later vendor payment deadline'},randomUUID(),record.id,record.revision);
       await payableCommand(f.db.pool,a.p.writer,'update',{data:{...record.data,dueDate:'2026-01-15'}},randomUUID(),record.id,record.revision+1);
       await a.p.acceptPayable(record.id,record.revision+2,randomUUID());};
   }
   const page=async()=>(await f.get(cashPath+'/sources?kind='+kind+'&jobId='+job)).json().items;
   const source=(await page()).find((r:V)=>r.id===record.id);assert.ok(source);
   let h=await f.saveCash(kind==='invoice'?'plan_invoice_receipt':'plan_vendor_payment',{[kind]:source.pin,date:day,confidence:'expected'},await f.active());
   const pick=async(k:string)=>(await f.get(cashPath+'/sources?kind='+k+'&jobId='+job)).json().items[0];
   if(kind==='invoice'){
     const original=(await f.get(cashPath+'/'+h.planId)).json().plan.lines[0],promise=await pick('promise');
     h=await f.saveCash('retime_collection_promise',{line:{id:original.id,revision:original.revision,sha256:original.sha256},promise:promise.pin,reason:'Dated carrier promise'},h);
     const l=(await f.get(cashPath+'/'+h.planId)).json().plan.lines.find((x:V)=>!x.promise);
     h=await f.saveCash('split_invoice_payers',{line:{id:l.id,revision:l.revision,sha256:l.sha256},carrierCents:'40000',carrierDate:day,homeownerDate:'2026-01-12',reason:'Separate expected receipt dates'},h);
     const authority=await pick('milestone'),{label,...fundingEvidence}=await pick('document');h=await f.saveCash('plan_funded_milestone',{authority:authority.pin,milestoneKey:authority.milestones[0].key,date:day,amountCents:'1000',fundingEvidence,reason:'Independently confirmed funded milestone'},h);
   }else{const po=await pick('purchase');h=await f.saveCash('plan_purchase_commitment',{purchase:po.pin,date:day,confidence:'committed'},h);}
   const fork=await f.saveCash('fork_cash_scenario',{title:'Source verification',reason:'Retain the exact original sources'},h);
   const {snapshot}=await approveCashSnapshot(f,fork),prepared=await f.saveCash('prepare_forecast_reconciliation',{snapshot:cashPin(snapshot),reason:'Trace original inputs'},snapshot);
   const review=await f.saveCash('review_forecast_reconciliation',{packet:cashPin(prepared),decision:'acknowledge_differences',reason:'Reviewed missing actuals and native sources.'},prepared,'reviewer');
   const url=cashPath+'/'+review.planId+'/reconciliation/'+review.revision+'?sha256='+review.sha256;
   const before=await f.get(url);assert.equal(before.statusCode,200,before.body);const packet=before.json(),entries:V[]=packet.sources;
   const native=entries.filter(r=>r.kind==='native_forecast_source'&&r.sourceKind===kind&&r.source.id===record.id);
   assert.equal(native.length,1);assert.equal(native[0]!.source.sha256,source.pin.sha256);
   const linked=entries.filter(r=>r.kind==='forecast_line'&&r.refKeys.includes(native[0]!.key));assert.equal(linked.length,kind==='invoice'?3:1);
   for(const k of (kind==='invoice'?['promise','milestone']:['purchase']))assert.ok(entries.some(r=>r.kind==='native_forecast_source'&&r.sourceKind===k));
   assert.equal(linked.reduce((n,r)=>n+BigInt(r.amountCents),0n),BigInt(source.amountCents));
   const document=entries.find(r=>r.kind==='forecast_document'&&r.source.jobId===job)!.source;
   assert.ok(native[0]!.refKeys.some((k:string)=>entries.find(r=>r.key===k)?.kind==='forecast_document'));
   await correct();assert.notEqual((await page()).find((r:V)=>r.id===record.id).pin.versionId,source.pin.versionId);
   const revision=(await withScope(f.db.pool,f.admin,c=>c.query('SELECT revision FROM roof_ops.document WHERE id=$1',[document.documentId]))).rows[0].revision;
   await uploadDocument(f.db.pool,f.admin,{jobId:job,documentId:document.documentId,expectedRevision:revision,key:randomUUID(),filename:'corrected-statement.png',mediaType:'image/png',bytes:receiptPng},{scanner:receiptScanner});
   assert.deepEqual((await f.get(url)).json(),packet);
   await withScope(f.db.owner,f.admin,async c=>{await c.query('SAVEPOINT original_forecast_validation');
     await c.query("UPDATE roof_ops.document_content SET bytes=decode('00','hex') WHERE id=(SELECT object_id FROM roof_ops.document_version WHERE id=$1)",[document.versionId]);
     const {history}=await import('../../src/cash-forecasts/service.js'),{verifiedForecastSources}=await import('../../src/cash-forecasts/source-lineage.js'),{savedSnapshot}=await import('../../src/cash-forecasts/forecast-baseline.js');
     const check=async()=>{const env=await history({c,ctx:f.admin,history:[],plan:null},review.planId),baseline=savedSnapshot(env,cashPin(snapshot));return verifiedForecastSources(env,baseline.facts,baseline.basis);};
     await assert.rejects(check,(err:Error&{status?:number})=>err.status===503);
     await c.query('ROLLBACK TO SAVEPOINT original_forecast_validation');});
   await withScope(f.db.owner,f.admin,c=>c.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'documents:read') WHERE id=$1",[f.admin.subject]));
   assert.equal((await f.get(url)).statusCode,403);
  }finally{await f.close();}
 }
 const f=await cashFixture();try{
  const {cashCloseSeed}=await import('./fixture-cash-close.js'),{cashDocumentActual}=await import('./fixture-cash-actual.js');
  const seed=await cashCloseSeed(f),{actual}=await cashDocumentActual(f,seed.outlay,seed.statement);
  const past=(await f.get(cashPath+'/'+actual.planId)).json().plan.lines.find((l:V)=>l.label==='Supplier payment');
  const declaration=await f.saveCash('declare_roll_outstanding',{actual:cashPin(actual),line:{id:past.id,revision:past.revision,sha256:past.sha256},
    remainingCents:'17000',followUpOn:'2026-01-13',statement:seed.unpaidEvidence,reason:'Documented partially unpaid supplier installment'},actual);
  const rolled=await f.saveCash('roll_forecast_week',{actual:cashPin(actual),title:'Source trace successor',reason:'Observed bank close'},declaration);
  const {snapshot}=await approveCashSnapshot(f,rolled),prepared=await f.saveCash('prepare_forecast_reconciliation',{snapshot:cashPin(snapshot),reason:'Verify the observed opening and unpaid carry'},snapshot);
  const rows=prepared.result.packet.sources,opening=rows.find((x:V)=>x.kind==='forecast_opening'),entry=rows.find((x:V)=>x.kind==='forecast_line'&&x.line.id===past.id);
  assert.equal(opening.review.sha256,actual.sha256);assert.ok(rows.find((r:V)=>opening.refKeys.includes(r.key)&&r.source.versionId===seed.statement.versionId));
  assert.equal(entry.amountCents,'17000');assert.equal(entry.carried[0].declaration.sha256,declaration.sha256);assert.equal(entry.carried[0].successor.sha256,rolled.sha256);
  assert.ok(rows.find((r:V)=>entry.refKeys.includes(r.key)&&r.source.versionId===seed.unpaidEvidence.versionId));
 }finally{await f.close();}
}