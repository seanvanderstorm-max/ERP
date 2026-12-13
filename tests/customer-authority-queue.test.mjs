import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyAuthorityQueuePage,verifyAuthorityPreview,verifyAuthorityPack} from '../src/lib/customer-authority-queue.mjs';
import {handoffByteHash,handoffReportHash} from '../src/lib/retained-report-hash.mjs';

const id=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),sha='a'.repeat(64),pin={id:id(1),revision:2,sha256:sha};
const filters={branchId:id(7),status:'open',search:'Ridge'};
const row=i=>({amendmentId:id(i),claimId:id(2),claimReference:'Claim C',jobId:id(3),jobNumber:'J-21',jobName:'Roof',
  customerId:id(4),customerName:'Customer',branchId:filters.branchId,title:'Ridge '+i,status:'open',nextAction:'price_draft',
  preparationAction:'price_draft',decisionStatus:'pending',amendment:pin,supplementEdition:{...pin,supplementId:id(5)},customerEdition:null,
  presentation:null,decision:null,effectiveAuthority:null,pendingInstrument:null,proposedNetCents:null});
const page={...filters,canExport:true,items:[row(10),row(11)],nextAfterId:id(11)};
test('queue pages retain the selected branch, status, search and strict UUID continuation',()=>{
  assert.equal(verifyAuthorityQueuePage(page,filters,2),page);
  const next={...page,items:[row(12)],nextAfterId:null};
  assert.equal(verifyAuthorityQueuePage(next,filters,2,id(11)),next);
  for(const altered of [{...page,branchId:id(6)},{...page,search:'ridge'},{...page,status:'all'},
    {...page,nextAfterId:id(10)},{...page,items:[row(11),row(10)]},{...page,items:[row(10),row(10)]},
    {...page,items:[{...row(10),branchId:id(6)}]},{...page,items:[{...row(10),decisionStatus:'signed'}]}]){
    assert.throws(()=>verifyAuthorityQueuePage(altered,filters,2));
  }
  assert.throws(()=>verifyAuthorityQueuePage(page,filters,1));
  assert.throws(()=>verifyAuthorityQueuePage(page,filters,2,id(10)));
});
test('audited review pack covers all matching pages and verifies the filters, snapshot and downloaded bytes',async()=>{
  const body={format:'roofus-customer-authority-queue-v1',...filters,count:3,items:[row(10),row(11),row(12)]};
  const expected=await handoffReportHash(body),preview={...filters,count:3,sha256:expected};
  assert.equal(verifyAuthorityPreview(preview,filters),preview);
  assert.throws(()=>verifyAuthorityPreview({...preview,status:'closed'},filters));
  const pack={...body,sha256:expected,exportId:id(21),capturedAt:'2026-11-21T12:00:00Z'};
  async function response(value){
    const bytes=new TextEncoder().encode(JSON.stringify(value));
    return new Response(bytes,{headers:{'content-type':'application/json','x-export-id':pack.exportId,
      'x-content-sha256':await handoffByteHash(bytes),'x-snapshot-sha256':expected}});
  }
  assert.equal((await verifyAuthorityPack(await response(pack),preview)).exportId,pack.exportId);
  for(const changed of [{...pack,count:2,items:page.items},{...pack,items:[row(10),row(11),{...row(12),title:'Replaced'}]},
    {...pack,branchId:id(8)},{...pack,exportId:id(29)}])await assert.rejects(verifyAuthorityPack(await response(changed),preview));
  const badFile=await response(pack);badFile.headers.set('x-content-sha256',sha);
  await assert.rejects(verifyAuthorityPack(badFile,preview));
});
