import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {reconciledPrice} from '../src/wip/price-bridge.js';
import {fileHead} from './helpers/depreciation-file.js';
import {assignedWorkpaper,changePath as C} from './helpers/wip-price.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';

test('approved additions, a deduction and a separately signed replacement produce one exact price bridge on a real uninsured job',async()=>{
  const f=await assignedWorkpaper();
  try{
    const base=(await f.get(f.B)).json();assert.equal(base.preview.closingCents,'10000000');assert.equal(base.preview.claimScope,'available');
    const term=f.observed('CO-1','140000','a'.repeat(64)),a=wipSaved(await f.post(C,term)),credit=wipSaved(await f.post(C,f.observed('CO-2','-15000','b'.repeat(64))));
    assert.equal((await f.get(f.B)).json().preview.closingCents,'10000000');
    assert.equal((await f.post(C+'/'+a.changeId,{action:'review_change',...fileHead(a),decision:'verify',reason:'Self review'})).statusCode,409);
    const first=wipSaved(await f.verify(a)),second=wipSaved(await f.verify(credit));
    assert.equal((await f.post(f.B,f.bridgeCommand(base))).statusCode,409);
    const calculated=(await f.get(f.B)).json();assert.deepEqual(calculated.preview.changes.map((s:V)=>s.id).sort(),[first.id,second.id].sort());assert.equal(calculated.preview.changeTotalCents,'125000');
    const key=randomUUID(),saved=wipSaved(await f.post(f.B,f.bridgeCommand(calculated),key));assert.equal(saved.data.closingCents,'10125000');
    assert.equal((await f.post(C,{...term,reference:'Duplicate signed PDF'})).statusCode,409);
    const newer=wipSaved(await f.post(C+'/'+a.changeId,{...term,...fileHead(first),amountCents:'120000',evidence:{...term.evidence,sha256:'c'.repeat(64)},reason:'Signed replacement for the same change.'}));
    assert.equal((await f.get(f.B)).json().preview.sha256,saved.data.sha256);wipSaved(await f.verify(newer));
    const revised=(await f.get(f.B)).json();assert.equal(revised.preview.closingCents,'10105000');assert.equal(revised.preview.changes.length,2);assert.equal(revised.latest.data.closingCents,'10125000');
    const updated=wipSaved(await f.post(f.B,f.bridgeCommand(revised)));assert.deepEqual((await f.get(f.B+'/revisions/1')).json().event,saved);
    assert.deepEqual((await f.post(f.B,f.bridgeCommand(calculated),key)).json().event,saved);
    assert.equal((await f.get(C+'/'+a.changeId+'/revisions/2')).json().event.sha256,first.sha256);
    const manifest=await financeManifest(f.db.pool,f.writer);assert.equal(manifest.wipSignedChangeEvents?.length,6);
    assert.deepEqual(manifest.wipPriceBridgeEvents?.map((r:V)=>r.event.sha256),[saved.sha256,updated.sha256]);
  }finally{await f.close();}
});
test('signed evidence remains private across revisions and a narrower viewer can read the retained totals without replacing a more complete source review',async()=>{
  const f=await assignedWorkpaper();
  try{
    const document=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'co-signed.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nSigned change\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const term={...f.observed('Signed field authorization','-1000','a'.repeat(64)),evidence:{kind:'job_document',documentId:document.document.id,versionId:document.version.id,sha256:document.version.sha256}};
    const o=wipSaved(await f.post(C,term));wipSaved(await f.verify(o));const state=(await f.get(f.B)).json(),saved=wipSaved(await f.post(f.B,f.bridgeCommand(state)));
    const limited=(await f.get(f.B,'restricted')).json();assert.equal(limited.latestRestricted,true);assert.equal(limited.latest,null);assert.equal(limited.latestSummary.closingCents,'9999000');
    assert.equal(limited.preview.claimScope,'restricted');assert.equal(limited.preview.jobScope,'restricted');assert.deepEqual(limited.preview.changes,[]);
    assert.equal(limited.canSave,false);assert.equal((await f.post(f.B,f.bridgeCommand(limited),randomUUID(),'restricted')).statusCode,409);
    assert.deepEqual((await f.get(C,'restricted')).json().items,[]);assert.equal((await f.get(C+'/'+o.changeId,'restricted')).statusCode,403);
    assert.equal((await f.get(f.B+'/revisions/1','restricted')).json().summary.sha256,saved.sha256);
    assert.ok(!JSON.stringify(limited).includes(document.version.id));assert.ok(!JSON.stringify(limited).includes(o.changeId));
    const preserved=await financeManifest(f.db.pool,f.restricted);assert.equal((preserved.wipPriceBridgeEvents?.[0] as V).restricted,true);
  }finally{await f.close();}
});
test('a signed instrument shown by two sources counts once and a known replacement takes precedence only when its lineage or identical signed terms support it',()=>{
  const assignment={id:'a',jobId:'j',revision:1,sha256:'a',cutoff:'2025-10-31',base:{sha256:'base',originalAmountCents:'50000'}};
  const native={sourceKind:'claim_amendment',changeId:'claim-1',sha256:'event-1',amountCents:'3500',signedDate:'2025-07-03',effectiveDate:'2025-07-03',baseSha256:'base',
    instrumentSha256:'first',originalInstrumentSha256:'first',priorInstrumentSha256s:[]};
  const direct={...native,sourceKind:'job_signed_change',changeId:'job-1',sha256:'event-2'};
  const check=(rows:V[])=>reconciledPrice(assignment,rows,'available','available');
  const mirrored=check([native,direct]);assert.equal(mirrored.changes.length,1);assert.equal(mirrored.excludedDuplicates.length,1);assert.equal(mirrored.closingCents,'53500');
  const changed={...native,sha256:'new',instrumentSha256:'replacement',priorInstrumentSha256s:['first'],amountCents:'-2400'};
  assert.equal(check([changed,direct]).closingCents,'47600');assert.equal(check([changed,direct]).excludedDuplicates[0]!.counted.sha256,'new');
  assert.equal(check([native,{...direct,amountCents:'3501'}]).conflicts.length,1);
  const ambiguous=check([changed,{...direct,instrumentSha256:'another-replacement',priorInstrumentSha256s:['first']}]);assert.equal(ambiguous.conflicts[0]!.sources.length,2);
  const differentBase=check([native,{...direct,baseSha256:'previous-base'}]);assert.deepEqual(differentBase.otherBaseSources.map(s=>s.changeId),['job-1']);
});
