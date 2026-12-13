import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {billingWorkpaperFixture,billingLine,originalPin} from './helpers/wip-billing-reconciliation.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
test('actual external invoice and credit lines, a partial original-linked reversal and included retainage reconcile to $35,000 billed; other reports, taxes and preparatory native events never duplicate gross',async()=>{
  const f=await billingWorkpaperFixture();try{
    const s=await f.billingState(),cmd=f.saveBills(s);const original=wipSaved(await f.post(f.S,billingLine()));assert.equal((await f.reviewBill(original,'writer')).statusCode,409);
    const invoice=wipSaved(await f.reviewBill(original));assert.equal((await f.post(f.billingPath,cmd)).statusCode,409);
    await f.recordBill(billingLine({sourceSystem:'Billing statement copy'}));const credit=await f.recordBill(billingLine({kind:'credit',documentKey:'C-1',reference:'CR-1',grossCents:'-200000',retainedCents:'-20000'}));
    const reversal=billingLine({kind:'reversal',documentKey:'REV-11',reference:'REV-11',billingDate:'2025-10-07',grossCents:'-100000',retainedCents:'-10000',reverses:originalPin(invoice)});
    assert.equal((await f.post(f.S,{...reversal,retainedCents:'-100001'})).statusCode,400);const rev=await f.recordBill(reversal);
    await f.recordBill(billingLine({kind:'invoice',documentKey:'TAX-1',reference:'Tax only',grossCents:'0',retainedCents:'0',taxCents:'12345'}));
    const state=await f.billingState();assert.deepEqual(state.preview.totals,{invoiceGrossCents:'3800000',creditGrossCents:'-200000',reversalGrossCents:'-100000',grossBilledCents:'3500000',retainedIncludedCents:'350000',taxCents:'12345',netDueBeforePaymentsCents:'3162345'});
    const key=randomUUID(),save=f.saveBills(state),edition=wipSaved(await f.post(f.billingPath,save,key));assert.equal(edition.items.length,4);
    const raw=edition.items.find((g:V)=>g.source.kind==='reversal');assert.equal(raw.reversesKey,edition.items.find((g:V)=>g.source.reference==='INV-875').key);assert.equal(raw.source.reverses.sha256,invoice.sha256);
    for(const e of [invoice,credit,rev])assert.deepEqual((await f.get(f.S+'/'+e.sourceId+'/revisions/'+e.revision)).json().event,e);
    const c=(await f.get(f.billingPath+'/native-context')).json();assert.ok(Array.isArray(c.preparations)&&Array.isArray(c.shadowEvents));
    assert.deepEqual((await f.post(f.billingPath,save,key)).json().event,edition);assert.deepEqual((await f.get(f.billingPath+'/revisions/1')).json().event,edition);
    const archived=await financeManifest(f.db.pool,f.writer);assert.equal(archived.wipBillingSourceEvents?.length,10);assert.equal(archived.wipBillingReconciliationEvents?.[0]?.event.sha256,edition.sha256);
  }finally{await f.close();}
});
test('competing reversals are limited across posted amounts, included hold, tax and unretained capacity, with prior private-source projections and corrected cutoff saved separately',async()=>{
  const f=await billingWorkpaperFixture();try{
    const file=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'posted-bill.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nPrivate original\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const source=await f.recordBill(billingLine({grossCents:'10000',retainedCents:'2000',taxCents:'100',evidence:{kind:'job_document',documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256}}));
    const base=billingLine({kind:'reversal',documentKey:'R-1',grossCents:'-7000',retainedCents:'-1000',taxCents:'-10',reverses:originalPin(source)});
    const x=wipSaved(await f.post(f.S,base)),y=wipSaved(await f.post(f.S,{...base,documentKey:'R-2'}));const results=await Promise.all([f.reviewBill(x),f.reviewBill(y)]);assert.deepEqual(results.map(r=>r.statusCode).sort(),[201,409]);
    assert.equal((await f.post(f.S,{...base,documentKey:'R-3',grossCents:'-3000',retainedCents:'0'})).statusCode,409);
    assert.equal((await f.post(f.S,{...base,documentKey:'R-4',grossCents:'0',retainedCents:'0',taxCents:'-91'})).statusCode,409);
    const retained=wipSaved(await f.post(f.billingPath,f.saveBills(await f.billingState())));assert.equal(retained.totals.grossBilledCents,'3000');
    const restricted=await f.billingState('restricted');assert.equal(restricted.canSave,false);assert.equal(restricted.preview.totals,null);assert.equal(restricted.latest,null);assert.equal(restricted.latestSummary,null);
    assert.deepEqual((await f.get(f.S,'restricted')).json().items,[]);assert.deepEqual((await f.get(f.billingPath+'/sources','restricted')).json().items,[]);
    assert.equal((await f.get(f.S+'/'+x.sourceId+'/revisions/1','restricted')).statusCode,403);
    assert.equal((await f.post(f.S+'/'+source.sourceId,{...billingLine({grossCents:'6000',retainedCents:'1500',taxCents:'90'}),...fileHead(source),reason:'Corrected gross invoice amount.'})).statusCode,409);
    await f.recordBill(billingLine({documentKey:'NOV-ONLY',billingDate:'2025-11-01'}));assert.equal((await f.billingState()).sourceCurrent,true);assert.deepEqual((await f.get(f.billingPath+'/revisions/1')).json().event,retained);
  }finally{await f.close();}
});
test('contradictory real ledger copies block an official cutoff while independent credits can be reversed in the opposite direction and earlier reconciliations can be reproduced',async()=>{
  const f=await billingWorkpaperFixture();try{
    const credit=await f.recordBill(billingLine({kind:'credit',grossCents:'-10000',retainedCents:'-1000',taxCents:'-200'}));const prior=wipSaved(await f.post(f.billingPath,f.saveBills(await f.billingState())));
    const alias=await f.recordBill(billingLine({sourceSystem:'Accounting statement',kind:'credit',grossCents:'-12000',retainedCents:'-1000',taxCents:'-200'}));const conflict=await f.billingState();
    assert.equal(conflict.preview.conflicts,true);assert.equal(conflict.preview.totals,null);assert.equal((await f.post(f.billingPath,f.saveBills(conflict))).statusCode,409);
    await f.recordBill({...billingLine({sourceSystem:'Accounting statement',kind:'credit',grossCents:'-10000',retainedCents:'-1000',taxCents:'-200'}),...fileHead(alias),reason:'Corrected vendor report.'},alias);
    await f.recordBill(billingLine({kind:'reversal',documentKey:'CREDIT-CORRECTION',grossCents:'4500',retainedCents:'500',taxCents:'75',reverses:originalPin(credit)}));
    const after=wipSaved(await f.post(f.billingPath,f.saveBills(await f.billingState())));assert.equal(after.totals.grossBilledCents,'-5500');assert.equal(after.totals.retainedIncludedCents,'-500');
    assert.deepEqual((await f.get(f.billingPath+'/revisions/1')).json().event,prior);
  }finally{await f.close();}
});
