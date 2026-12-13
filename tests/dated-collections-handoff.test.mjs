import test from 'node:test';
import assert from 'node:assert/strict';
import {handoffSelection,jobHandoffGrants,verifiedHandoffFile,verifyDatedHandoff} from '../src/lib/dated-collections-handoff.mjs';
import {handoffByteHash,handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),hash='a'.repeat(64),job={id:id(1),branchId:id(2)};
const ctx={branchIds:[job.branchId],grants:['jobs:read','claims:read','billing:read','cash:read','documents:read','claim-collections:read']},day='2026-02-24';
const sections=jobHandoffGrants(ctx),query=handoffSelection(day,sections,ctx,day),pin={id:id(4),revision:1,sha256:hash};
const source={kind:'external',sourceId:id(5),reviewSha256:hash};
const native={kind:'roofus',applicationId:id(6),applicationVersionId:id(7),invoiceId:id(8),invoiceVersionId:id(9),receiptId:id(10),receiptVersionId:id(11)};
const app={source,sourceSystem:'Accounting',accountReference:'Books',invoiceReference:'INV-1',applicationReference:'APP-1',applicationDate:day,appliedCents:'9000',
  receiptReference:'CHK111',receiptTrace:'Bank 111',receiptDate:day,receiptCents:'17500',payerName:'Carrier A',payerRole:'carrier'};
const receipt={status:'externally_recorded',receiptReference:app.receiptReference,receiptTrace:app.receiptTrace,receiptDate:day,receiptCents:'17500',payerRole:'carrier',payerName:'Carrier A',
  appliedToJobCents:'11000',applications:[app,{...app,source:native,sourceSystem:'RoofUs'},{...app,source:native,sourceSystem:'RoofUs',invoiceReference:'INV-2',appliedCents:'2000'}]};
const proof={action:'record',recordedAt:day+'T14:30:00Z',actor:'operator',sourceReference:'Contact log',evidence:null,event:pin};
const row={kind:'promise',recordId:id(3),claimId:null,title:'Owner',status:'open',amountCents:'4250',source:pin,apiPath:'/v1/jobs/'+job.id+'/collection-promises/'+id(3),evidence:[proof]};
const funds={grossHeldCents:'40000',availableCents:'0',disputedCents:'10000',supersededCents:'30000',returnedHeldCents:'0',releasedCents:'20000',netObservedHeldCents:'10000'};
const cash={bankClearanceVerified:false,financialEffect:'none',recordedReceiptCents:'17500',nativePreparationReceiptCents:'0',externallyAppliedToJobCents:'9000',nativeOnlyAppliedToJobCents:'2000',
  matchedApplicationCents:'1000',receipts:[receipt],exceptions:[],matches:[{kind:'promise',targetId:row.recordId,claimId:null,amountCents:'1000',sourceStatus:'externally_recorded',
    receiptReference:app.receiptReference,invoiceReference:app.invoiceReference,applicationReference:app.applicationReference,source,event:{...pin,id:id(12)}}]};
const register={...pin,id:id(24)},release={...pin,id:id(25),revision:2},checkId=id(23),claimId=id(22);
const check={...funds,checkId,claimId,faceCents:'60000',source:release,registration:register,checkReference:'CHK-1',checkDate:day,sourceReference:'Check image',
  apiPath:'/v1/claims/'+claimId+'/held-checks/'+checkId,stop:pin,returned:{...pin,id:id(26)},replacement:{checkId:id(28),event:{...pin,id:id(27)},source:pin},
  releases:[{...release,checkId,releaseReference:'REL-2',sourceReference:'Receipt',releaseDate:day,amountCents:'20000'}]};
const base={format:'roofus-collections-handoff-v1',jobId:job.id,branchId:job.branchId,asOfDate:day,timeZone:'America/Chicago',basis:'recorded_by_day',sections,cases:[row],observedFunds:funds,observedFundSources:[check],cash,financialEffect:'none'};
async function stamp(v){return {...v,sha256:await handoffReportHash(v)};}
test('the whole receipt and mixed mirrored applications reconcile independently from attributed cents',async()=>{
  const report=await stamp(base);assert.equal(await verifyDatedHandoff(report,job,query,ctx),report);
  for(const fields of [{recordedReceiptCents:'35000'},{externallyAppliedToJobCents:'11000',nativeOnlyAppliedToJobCents:'0'},{matchedApplicationCents:'11000'},{bankClearanceVerified:true}]){
    await assert.rejects(async()=>verifyDatedHandoff(await stamp({...base,cash:{...cash,...fields}}),job,query,ctx));
  }
  await assert.rejects(async()=>verifyDatedHandoff(await stamp({...base,observedFunds:{...funds,returnedHeldCents:'10000'}}),job,query,ctx));
  await assert.rejects(async()=>verifyDatedHandoff(await stamp({...base,observedFundSources:[]}),job,query,ctx));
  await assert.rejects(async()=>verifyDatedHandoff(await stamp({...base,observedFundSources:[{...check,releases:[]}]}),job,query,ctx));
});
test('closed sections conceal claim cases, accounting and private evidence, while preserving direct job events',async()=>{
  const opts={...sections,claims:false,cash:false,documents:false},q=handoffSelection(day,opts,ctx,day),limited={...base,sections:opts,observedFunds:null,observedFundSources:null,cash:null};
  await verifyDatedHandoff(await stamp(limited),job,q,ctx);
  for(const v of [{...limited,cash},{...limited,observedFunds:funds},{...limited,cases:[{...row,evidence:[{...proof,evidence:{kind:'job_document',documentId:id(13),versionId:id(14),sha256:hash}}]}]},
    {...limited,cases:[{...row,evidence:[{...proof,recordedAt:'2026-02-25T12:30:00Z'}]}]},{...limited,cases:[{...row,apiPath:'/v1/jobs/'+id(20)}]}]){
    await assert.rejects(async()=>verifyDatedHandoff(await stamp(v),job,q,ctx));
  }
  assert.throws(()=>handoffSelection(day,{...opts,billing:false},ctx,day));assert.throws(()=>handoffSelection('2026-02-25',sections,ctx,day));
});
test('verified export must carry the exact reviewed scope and source, even when alternate bytes have a valid checksum',async()=>{
  const reviewed=await stamp(base);
  async function response(r){const bytes=new TextEncoder().encode(JSON.stringify(r)+'\n');return new Response(bytes,{headers:{'content-type':'application/json','x-export-id':id(19),'x-content-sha256':await handoffByteHash(bytes)}});}
  assert.equal((await verifiedHandoffFile(await response(reviewed),reviewed)).id,id(19));
  await assert.rejects(async()=>verifiedHandoffFile(await response({...reviewed,cases:[]}),reviewed));
});
