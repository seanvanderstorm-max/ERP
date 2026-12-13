import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {assignmentPath,assignPolicy} from './helpers/wip-assignment.js';
import {classificationFixture} from './helpers/wip-cost-classification.js';
import {costPath,observedCost} from './helpers/wip-cost-inventory.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';
async function materialFixture(){
  const f=await classificationFixture();try{
    const cl=wipSaved(await f.post(f.K,f.command(f.decisions,(await f.get(f.K)).json()))),M=f.W+'/materials',list=(await f.get(M)).json();
    assert.equal(list.items.length,1);const material=list.items[0],P=M+'/'+material.key;
    const basic=(s:V,action:string,date:string)=>({action,expectedRevision:s.revision,expectedSha256:s.sha256,inventoryRevision:s.inventory.revision,inventorySha256:s.inventory.sha256,
      sourceSha256:s.source.sha256,movementDate:date,reason:'Compared the actual count and cost with the warehouse record.',evidence:{kind:'external_reference',reference:'Signed yard ticket',sha256:'c'.repeat(64)}});
    return {...f,cl,M,material,P,basic,state:async()=>(await f.get(P)).json()};
  }catch(e){await f.close();throw e;}
}
test('material storage and partial installation move one original cost by actual location, trace named policy treatment and leave source and classification totals unchanged',async()=>{
  const f=await materialFixture();try{
    const initial=await f.state(),key=randomUUID();assert.equal(initial.position.sourceCents,'120000');assert.equal(initial.sourceCurrent,true);assert.equal(initial.classification.ruleCode,'STORE');
    assert.equal((await f.app.inject({url:initial.classificationPath,headers:{authorization:'writer'}})).json().event.sha256,f.cl.sha256);
    const put={...f.basic(initial,'store_material','2025-09-25'),location:'East yard',amountCents:'90000'},stored=wipSaved(await f.post(f.P,put,key));
    assert.deepEqual(stored.position,{sourceCents:'120000',storedCents:'90000',installedFromStorageCents:'0',untrackedCents:'30000',locations:[{location:'East yard',storedCents:'90000'}]});
    const state=await f.state(),use={...f.basic(state,'install_material','2025-10-10'),location:' EAST  YARD ',amountCents:'30000'};
    assert.equal((await f.post(f.P,{...use,location:'West yard'})).statusCode,409);assert.equal((await f.post(f.P,{...use,amountCents:'90001'})).statusCode,409);
    const installed=wipSaved(await f.post(f.P,use));assert.equal(installed.location,'East yard');assert.equal(installed.position.storedCents,'60000');
    assert.equal(installed.position.installedFromStorageCents,'30000');assert.equal(installed.position.untrackedCents,'30000');assert.equal(installed.source.sha256,stored.source.sha256);
    assert.deepEqual((await f.post(f.P,put,key)).json().event,stored);assert.deepEqual((await f.get(f.P+'/revisions/1')).json().event,stored);
    const r=f.basic(await f.state(),'reverse_material','2025-10-12');
    assert.equal((await f.post(f.P,{...r,targetId:stored.id,targetSha256:stored.sha256})).statusCode,409);
    const reversed=wipSaved(await f.post(f.P,{...r,targetId:installed.id,targetSha256:installed.sha256}));
    assert.deepEqual(reversed.position,stored.position);assert.equal((await f.post(f.P,{...r,...fileHead(reversed),targetId:installed.id,targetSha256:installed.sha256})).statusCode,409);
    const archive=await financeManifest(f.db.pool,f.writer);assert.deepEqual(archive.wipMaterialCostEvents?.map((r:V)=>r.event.sha256),[stored.sha256,installed.sha256,reversed.sha256]);
    assert.equal((await f.get(f.K)).json().latest.sha256,f.cl.sha256);assert.equal((await f.get(f.W)).json().latest.totalCents,f.inventory.totalCents);
  }finally{await f.close();}
});
test('an amended material cost cannot silently absorb a prior balance, its private movement evidence is protected, and an erroneous movement can be reversed before re-anchoring a reduced cost',async()=>{
  const f=await materialFixture();try{
    const uploaded=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'stock.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nStored on roof\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const initial=await f.state(),source=initial.source,evidence={kind:'job_document',documentId:uploaded.document.id,versionId:uploaded.version.id,sha256:uploaded.version.sha256};
    const s=wipSaved(await f.post(f.P,{...f.basic(initial,'store_material','2025-10-01'),amountCents:'90000',location:'Locker 8',evidence}));
    const hidden=(await f.get(f.P,'restricted')).json();assert.equal(hidden.historyRestricted,true);assert.equal(hidden.position,null);assert.equal(hidden.canRecord,false);assert.ok(!JSON.stringify(hidden).includes('Locker 8'));
    assert.equal((await f.get(f.P+'/revisions/1','restricted')).json().event,null);
    const changed=wipSaved(await f.post(costPath+'/'+source.sourceId,{...observedCost({category:'materials',reference:'MAT-25',amountCents:'60000'}),...fileHead(source),reason:'The supplier corrected the project share.'}));wipSaved(await f.reviewCost(changed));
    const candidates=(await f.get(f.W+'/candidates')).json().items;wipSaved(await f.post(f.W,f.select(candidates,(await f.get(f.W)).json())));
    let v=await f.state();assert.equal(v.sourceCurrent,false);assert.equal(v.source.amountCents,'60000');assert.equal(v.position.sourceCents,'120000');
    assert.equal((await f.post(f.P,f.basic(v,'reconcile_material_source','2025-10-05'))).statusCode,409);
    wipSaved(await f.post(f.P,{...f.basic(v,'reverse_material','2025-10-05'),targetId:s.id,targetSha256:s.sha256}));v=await f.state();assert.equal(v.sourceCurrent,false);assert.equal(v.position.storedCents,'0');
    const reconciled=wipSaved(await f.post(f.P,f.basic(v,'reconcile_material_source','2025-10-06')));assert.equal(reconciled.amountCents,'0');assert.equal(reconciled.position.sourceCents,'60000');
    const now=await f.state();assert.equal(now.sourceCurrent,true);assert.equal(now.position.untrackedCents,'60000');assert.equal(now.classification,null);
  }finally{await f.close();}
});
test('a next-period installation draws down the previous cutoff’s documented stock once and the earlier workpaper keeps its original dated position',async()=>{
  const f=await materialFixture();try{
    const s=wipSaved(await f.post(f.P,{...f.basic(await f.state(),'store_material','2025-10-29'),location:'South yard',amountCents:'90000'}));
    const day='2025-11-30',W='/wip-workpaper/cost-inventories/'+day,P=W+'/materials/'+f.material.key;
    wipSaved(await f.post(assignmentPath+'/'+day,assignPolicy(f.obligations,f.policy,f.review)));
    const candidates=(await f.get(W+'/candidates')).json().items;wipSaved(await f.post(W,f.select(candidates,(await f.get(W)).json())));
    const next=(await f.get(P)).json();assert.equal(next.position.storedCents,'90000');assert.equal(next.sha256,s.sha256);
    const i=wipSaved(await f.post(P,{...f.basic(next,'install_material','2025-11-02'),location:'South yard',amountCents:'30000'}));assert.equal(i.position.storedCents,'60000');
    const prior=await f.state();assert.equal(prior.laterMovements,true);assert.equal(prior.canRecord,false);assert.equal(prior.sha256,s.sha256);assert.deepEqual(prior.position,s.position);
    assert.equal((await f.post(f.P,{...f.basic(prior,'store_material','2025-10-30'),location:'East yard',amountCents:'100'})).statusCode,409);
    assert.equal((await f.get(f.P+'/revisions/2')).statusCode,404);assert.equal((await f.get(P+'/revisions/1')).json().event.sha256,s.sha256);
  }finally{await f.close();}
});
