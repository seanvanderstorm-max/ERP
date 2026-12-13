import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {openItem,reconcilingFixture,resolveItem} from './helpers/wip-reconciling-item.js';
import {wipSaved} from './helpers/wip-workpaper.js';
test('assigned control differences carry across cutoffs without a second posting, preserve assignment and disposition effective dates and direct the controller to the exact original accepted evidence',async()=>{
  const f=await reconcilingFixture();try{
    const s=await f.listItems(),cmd=openItem(s,'2025-11-01'),k=randomUUID(),open=wipSaved(await f.post(f.I,cmd,k));
    assert.equal(s.canOpen,true);assert.equal(open.differenceCents,'1537');assert.equal(open.control.sha256,f.compared.sha256);assert.deepEqual((await f.post(f.I,cmd,k)).json().event,open);
    assert.deepEqual((await f.listItems()).items,[]);assert.equal((await f.listItems('2025-11-01')).items[0].owner,'Tonya, controller');assert.equal((await f.listItems('2025-11-01')).control,null);
    const route=f.I+'/'+open.itemId,assign={action:'assign_reconciling_item',...fileHead(open),date:'2025-11-10',owner:'Cost accountant',dueDate:'2025-11-09',evidenceRequest:'Obtain the dated adjustment register.',reason:'Reassigned the overdue evidence request.'};
    const changed=wipSaved(await f.post(route,assign));assert.equal((await f.listItems('2025-11-09')).items[0].event.sha256,open.sha256);assert.equal((await f.listItems('2025-11-11')).items[0].owner,'Cost accountant');
    assert.equal((await f.post(route,resolveItem(changed,'2025-11-08'),randomUUID(),'reviewer')).statusCode,400);
    const end=await f.resolveItem(changed,'2025-11-20');assert.equal(end.control.sha256,f.compared.sha256);assert.equal(end.disposition.evidence.reference,'Reviewed controller reconciliation and ledger detail');
    assert.equal((await f.listItems('2025-11-18','open')).items.length,1);assert.equal((await f.listItems('2025-11-22','open')).items.length,0);assert.equal((await f.listItems('2025-11-22','resolved')).items[0].event.sha256,end.sha256);
    assert.equal((await f.get(route)).json().canAssign,false);assert.deepEqual((await f.get(route+'/revisions/1')).json().event,open);assert.deepEqual((await f.get(f.C+'/revisions/2')).json().event,f.compared);
    assert.equal((await f.post(f.I,openItem(await f.listItems(),f.cutoff))).statusCode,409);assert.equal((await financeManifest(f.db.pool,f.writer)).wipReconcilingItemEvents?.length,3);
  }finally{await f.close();}
});
test('one open variance per job-level external ledger under concurrency, while zero differences cannot open, and a newly verified control can support a later case after the first disposition',async()=>{
  const f=await reconcilingFixture();try{
    const s=await f.listItems(),cmd=openItem(s,f.cutoff),responses=await Promise.all([f.post(f.I,cmd),f.post(f.I,cmd)]);
    assert.deepEqual(responses.map(r=>r.statusCode).sort(),[201,409]);const first=responses.find(r=>r.statusCode===201)!.json().event;
    const revised=await f.reviewControl(await f.prepareControl({reportReference:'Reissued October control',externalCents:'301567'}));
    assert.equal((await f.listItems()).canOpen,false);assert.equal((await f.post(f.I,openItem(await f.listItems(),'2025-11-07'))).statusCode,409);
    await f.resolveItem(first,'2025-11-05');assert.equal((await f.post(f.I,openItem(await f.listItems(),'2025-11-02'))).statusCode,409);
    const second=await f.openItem('2025-11-06');assert.equal(second.differenceCents,'1567');assert.equal(second.control.sha256,revised.sha256);assert.notEqual(second.itemId,first.itemId);
    const page=(await f.get(f.I+'?cutoff=2025-11-30&status=all&limit=1')).json();assert.equal(page.items.length,1);
    const next=(await f.get(f.I+'?cutoff=2025-11-30&status=all&limit=1&afterId='+page.nextAfterId)).json();assert.equal(next.items.length,1);assert.notEqual(next.items[0].itemId,page.items[0].itemId);
    await f.resolveItem(second,'2025-11-09');await f.reviewControl(await f.prepareControl({reportReference:'Adjusted final statement',externalCents:'300000'}));
    assert.equal((await f.listItems()).canOpen,false);assert.equal((await f.post(f.I,openItem(await f.listItems(),'2025-11-10'))).statusCode,409);
  }finally{await f.close();}
});
