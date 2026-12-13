import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {createApp} from '../src/http/app.js';
import {provisionMembership} from '../scripts/provision-identity.js';
import {costFixture} from './helpers/cost-fixture.js';
import {setupDatabase} from './helpers/database.js';
import {groupCosts} from '../src/wip/cost-inventory.js';
import {fileHead} from './helpers/depreciation-file.js';
import {costPath as C,inventoryFixture,observedCost} from './helpers/wip-cost-inventory.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
test('an uninsured job selects two original dated costs from three source reports and reproduces its original cost inventory after a disputed mirror correction',async()=>{
  const f=await inventoryFixture(),Q=f.W+'/candidates';
  try{
    const labor=observedCost(),original=wipSaved(await f.post(C,labor)),R=C+'/'+original.sourceId;
    assert.equal((await f.get(Q)).json().items.length,0);assert.equal((await f.post(R,{action:'review_cost',...fileHead(original),decision:'verify',reason:'Self review'})).statusCode,409);
    const verified=wipSaved(await f.reviewCost(original));assert.equal((await f.post(C,{...labor,vendorName:' NORTH  TX LABOR'})).statusCode,409);
    const mirrorInput=observedCost({sourceSystem:'Controller source ledger',accountReference:'Cost control register',vendorName:'north tx LABOR',evidence:{...labor.evidence,sha256:'b'.repeat(64)}});
    const mirror=await f.record(mirrorInput);
    await f.record(observedCost({evidenceKind:'credit',reference:'CR-14',category:'materials',amountCents:'-50000'}));
    await f.record(observedCost({reference:'INV-LATE',accountingDate:'2025-11-01',amountCents:'12000'}));
    const view=(await f.get(Q)).json();assert.equal(view.items.length,2);assert.equal(view.scope.external,'available');
    const combined=view.items.find((v:V)=>v.reports.length===2);assert.deepEqual(combined.reports.map((r:V)=>r.amountCents),['3200000','3200000']);
    assert.deepEqual(combined.reports.map((r:V)=>r.sha256).sort(),[verified.sha256,mirror.sha256].sort());
    const one=(await f.get(Q+'?limit=1')).json(),two=(await f.get(Q+'?limit=1&afterKey='+one.nextAfterKey)).json();assert.equal(two.nextAfterKey,null);assert.deepEqual([one.items[0].key,two.items[0].key],view.items.map((v:V)=>v.key));
    const current=(await f.get(f.W)).json(),cmd=f.select(view.items,current),key=randomUUID();assert.equal((await f.post(f.W,{...cmd,selections:[cmd.selections[0],cmd.selections[0]]})).statusCode,400);
    const saved=wipSaved(await f.post(f.W,cmd,key));assert.equal(saved.totalCents,'3150000');
    const pending=wipSaved(await f.post(C+'/'+mirror.sourceId,{...mirrorInput,...fileHead(mirror),amountCents:'3210000',reason:'Register corrected the labor figure.'}));
    assert.equal((await f.get(Q)).json().items.find((v:V)=>v.key===combined.key).status,'available');wipSaved(await f.reviewCost(pending));
    const disputed=(await f.get(Q)).json().items.find((v:V)=>v.key===combined.key);assert.equal(disputed.status,'conflict');assert.equal(disputed.source,null);
    assert.deepEqual(disputed.reports.map((r:V)=>r.amountCents).sort(),['3200000','3210000']);
    assert.equal((await f.post(f.W,{...cmd,...fileHead(saved),reason:'Recheck'})).statusCode,409);assert.deepEqual((await f.get(f.W+'/revisions/1')).json().event,saved);
    assert.deepEqual((await f.post(f.W,cmd,key)).json().event,saved);assert.equal((await f.get(R+'/revisions/2')).json().event.sha256,verified.sha256);
    const onlyCredit=view.items.filter((v:V)=>v.key!==combined.key);const reduced=wipSaved(await f.post(f.W,f.select(onlyCredit,(await f.get(f.W)).json())));assert.equal(reduced.totalCents,'-50000');
    const finances=await financeManifest(f.db.pool,f.writer);assert.equal(finances.wipObservedCostEvents?.length,10);assert.deepEqual(finances.wipCostInventoryEvents?.map((r:V)=>r.event.sha256),[saved.sha256,reduced.sha256]);
  }finally{await f.close();}
});
test('a private source can be independently verified but its versions and evidence stay restricted, while a scoped viewer can still see the previously selected cost total',async()=>{
  const f=await inventoryFixture(),Q=f.W+'/candidates';
  try{
    const doc=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'labor.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nCost inventory\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const payload=observedCost({evidence:{kind:'job_document',documentId:doc.document.id,versionId:doc.version.id,sha256:doc.version.sha256}});
    assert.equal((await f.post(C,payload,randomUUID(),'restricted')).statusCode,403);
    assert.equal((await f.post(C,{...payload,amountCents:'0'})).statusCode,400);assert.equal((await f.post(C,{...payload,evidenceKind:'credit'})).statusCode,400);
    const cost=await f.record(payload),initial=(await f.get(f.W)).json(),empty=wipSaved(await f.post(f.W,f.select([],initial)));assert.equal(empty.totalCents,'0');
    const items=(await f.get(Q)).json().items,saved=wipSaved(await f.post(f.W,f.select(items,(await f.get(f.W)).json())));
    const limited=(await f.get(Q,'restricted')).json();assert.deepEqual(limited.items,[]);assert.equal(limited.scope.external,'restricted');
    assert.equal((await f.get(C+'/'+cost.sourceId+'/revisions/2','restricted')).statusCode,403);
    const v=(await f.get(f.W,'restricted')).json();assert.equal(v.latestRestricted,true);assert.equal(v.latestSummary.totalCents,'3200000');assert.equal(v.canSave,false);
    assert.equal((await f.get(f.W+'/revisions/2','restricted')).json().summary.sha256,saved.sha256);assert.equal((await f.get(f.W+'/revisions/1','restricted')).json().event.sha256,empty.sha256);
    const redacted=await financeManifest(f.db.pool,f.restricted);assert.equal(redacted.wipCostInventoryEvents?.[1]?.restricted,true);
    assert.ok(!JSON.stringify(redacted.wipCostInventoryEvents).includes(doc.version.id));
  }finally{await f.close();}
});
test('reconciliation preserves the legacy material spelling and counts a matching external line once, while a discrepant dated native amount needs resolution',()=>{
  const base={economicKey:'source',amountCents:'19351',category:'material',accountingDate:'2025-08-20',sourceKind:'native_cost',sha256:'a',sourceId:'internal',lineReference:'12'};
  const ext={...base,sourceKind:'external_cost',sourceSystem:'QBO',sha256:'b',sourceId:'external',category:'materials'};
  const [same]=groupCosts([base,ext]);assert.equal(same!.source.sha256,'b');assert.equal(same!.reports[1].category,'material');
  assert.equal(groupCosts([base,{...ext,accountingDate:'2025-08-21'}])[0]!.status,'conflict');
});
test('the actual native invoice route and an independently observed external book line appear as two reports contributing one original cost',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-05-12T16:00:00Z').valueOf()});const db=await setupDatabase();
  try{
    const f=await costFixture(db);await f.prepareCostSource();
    const grants=['jobs:read','contracts:read','finance:read','finance:review'],member=await provisionMembership(db.owner,{issuer:'https://workpaper.example.test',subject:'second-controller',
      tenantId:f.writer.tenantId,entityId:f.writer.entityId,branchIds:[String(f.job.branchId)],grants,operator:'fixture',reason:'Independently verify the externally recorded cost counterpart.'});
    const reviewer={...f.writer,subject:member.id,branchIds:[String(f.job.branchId)],grants},app=createApp({pool:db.pool,authenticate:async token=>token==='reviewer'?reviewer:f.writer});
    try{
      const J='/v1/jobs/'+f.job.id,Q=J+'/wip-workpaper/cost-inventories/'+f.sourceData.accountingDate+'/candidates';
      const browse=async()=>(await app.inject({url:Q,headers:{authorization:'writer'}})).json().items;
      const [native]=await browse();assert.equal(native.source.sourceKind,'native_cost');assert.equal(native.source.amountCents,'10900');
      const source=native.source,payload=observedCost({vendorName:source.vendorName,reference:source.reference,lineReference:source.lineReference,category:'materials',
        amountCents:source.amountCents,sourceSystem:'Books of record',accountingDate:source.accountingDate,serviceDate:null});
      const send=(path:string,payload:V,who:string)=>app.inject({method:'POST',url:J+C+path,headers:{authorization:who,'idempotency-key':randomUUID()},payload});
      const observation=wipSaved(await send('',payload,'writer'));wipSaved(await send('/'+observation.sourceId,{action:'review_cost',...fileHead(observation),decision:'verify',reason:'Compared matching supplier invoice in the external books.'},'reviewer'));
      const found=await browse();assert.equal(found.length,1);assert.equal(found[0].source.bookStatus,'externally_recorded');assert.equal(found[0].source.amountCents,'10900');
      assert.deepEqual(found[0].reports.map((r:V)=>r.bookStatus),['externally_recorded','unconfirmed']);assert.equal(found[0].reports[1].disputedCents,'900');
    }finally{await app.close();}
  }finally{await db.close();t.mock.timers.reset();}
});
