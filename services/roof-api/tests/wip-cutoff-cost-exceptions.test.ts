import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {cutoffExceptions} from '../src/wip/cutoff-cost-exceptions.js';
import {uploadDocument} from '../src/documents/service.js';
import {fileHead} from './helpers/depreciation-file.js';
import {costPath,inventoryFixture,observedCost} from './helpers/wip-cost-inventory.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
test('dated service establishes a cutoff exception, missing evidence stays unknown, signed credits reduce the review amount, and the accepted inventory remains unchanged',async()=>{
  const f=await inventoryFixture(),R=f.W+'/cutoff-exceptions';try{
    const before=await f.record(observedCost({reference:'Known earlier cost',accountingDate:'2025-10-31'}));
    const c=(await f.get(f.W+'/candidates')).json().items,inventory=wipSaved(await f.post(f.W,f.select(c,(await f.get(f.W)).json())));
    const earlier=observedCost({reference:'Known earlier cost',accountingDate:'2025-11-01',serviceDate:'2025-10-09',amountCents:'3200000'}),change=wipSaved(await f.post(costPath+'/'+before.sourceId,{...earlier,...fileHead(before),reason:'External books show a November accounting date.'}));wipSaved(await f.reviewCost(change));
    await f.record(observedCost({reference:'Known earlier cost',accountingDate:'2025-11-01',serviceDate:null,sourceSystem:'Supplier confirmation'}));
    await f.record(observedCost({reference:'Service not shown',accountingDate:'2025-11-02',serviceDate:null,amountCents:'5000'}));
    await f.record(observedCost({reference:'New period work',accountingDate:'2025-11-02',serviceDate:'2025-11-01',amountCents:'8000'}));
    await f.record(observedCost({reference:'Late credit',evidenceKind:'credit',accountingDate:'2025-11-03',serviceDate:'2025-10-31',amountCents:'-3250'}));
    const first=(await f.get(R+'?throughDate=2025-10-31')).json();assert.deepEqual(first.items,[]);assert.equal(first.totals.earlierServiceCount,0);
    const all=(await f.get(R+'?throughDate=2025-11-03')).json();assert.deepEqual(all.totals,{earlierServiceCount:2,unknownServiceDateCount:1,conflictingEvidenceCount:0,externallyRecordedCents:'3196750',nativeOnlyCents:'0'});
    const late=all.items.find((r:V)=>r.source.reference==='Known earlier cost'),unknown=all.items.find((r:V)=>r.status==='unknown_service_date');
    assert.equal(late.serviceDate,'2025-10-09');assert.equal(late.servicePeriod,'2025-10');assert.equal(late.accountingPeriod,'2025-11');assert.equal(late.reports.length,2);
    assert.equal(late.selectedInCutoff.inventory.sha256,inventory.sha256);assert.deepEqual((await f.app.inject({url:late.selectedInCutoff.inventory.apiPath,headers:{authorization:'writer'}})).json().event,inventory);
    assert.equal(unknown.amountCents,'5000');assert.equal(unknown.servicePeriod,null);assert.equal(unknown.selectedInCutoff,null);
    const page=(await f.get(R+'?throughDate=2025-11-03&limit=1')).json();assert.deepEqual(page.totals,all.totals);
    const next=(await f.get(R+'?throughDate=2025-11-03&limit=2&afterKey='+page.nextAfterKey)).json();assert.equal(next.nextAfterKey,null);assert.deepEqual([...page.items,...next.items],all.items);
    assert.equal((await f.get(R+'?throughDate=2025-10-30')).statusCode,400);assert.equal((await f.get(R+'?throughDate=2099-12-31')).statusCode,400);
    assert.deepEqual((await f.get(f.W)).json().latest,inventory);assert.equal((await f.get(R+'?throughDate=2025-11-02')).json().totals.externallyRecordedCents,'3200000');
  }finally{await f.close();}
});
test('conflicting service dates cannot turn into a confirmed exception and a private report cannot leak source totals to an operator without its document grant',async()=>{
  const f=await inventoryFixture(),R=f.W+'/cutoff-exceptions?throughDate=2025-11-02';try{
    const a=observedCost({accountingDate:'2025-11-01',serviceDate:'2025-10-01',amountCents:'12100'});await f.record(a);
    const document=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'dated-ticket.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nTicket\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const evidence={kind:'job_document',documentId:document.document.id,versionId:document.version.id,sha256:document.version.sha256};
    await f.record({...a,sourceSystem:'Field office',serviceDate:'2025-11-01',evidence});
    const all=(await f.get(R)).json();assert.equal(all.items[0].status,'conflicting_evidence');assert.equal(all.items[0].source,null);assert.equal(all.items[0].amountCents,null);
    assert.deepEqual(all.items[0].reports.map((r:V)=>r.serviceDate).sort(),['2025-10-01','2025-11-01']);assert.equal(all.totals.externallyRecordedCents,'0');
    const limited=(await f.get(R,'restricted')).json();assert.equal(limited.scope.external,'restricted');assert.equal(limited.items.length,1);assert.equal(limited.items[0].reports.length,1);
    assert.equal(limited.totals.externallyRecordedCents,'12100');assert.ok(!JSON.stringify(limited).includes(document.version.id));
  }finally{await f.close();}
});
test('native operational accounting dates and physical delivery without a service date remain independently attributed',()=>{
  const row={economicKey:'native',sourceKind:'native_cost',sourceId:'native',lineReference:'1',amountCents:'10900',category:'material',accountingDate:'2025-11-01',deliveryDate:'2025-10-05',
    serviceDate:null,bookStatus:'unconfirmed',sha256:'proof'};
  const result=cutoffExceptions([row,{...row,economicKey:'dated',sourceId:'other',serviceDate:'2025-10-15',sha256:'second'}],'2025-10-31',null);
  assert.equal(result.totals.nativeOnlyCents,'10900');assert.equal(result.totals.externallyRecordedCents,'0');assert.equal(result.totals.unknownServiceDateCount,1);
  assert.equal(result.items.find(r=>r.key==='native')!.serviceDate,null);
});
