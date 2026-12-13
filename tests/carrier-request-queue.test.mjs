import test from 'node:test';
import assert from 'node:assert/strict';
import {requestQueuePath,verifyRequestPage} from '../src/lib/carrier-request-queue.mjs';

const uuid=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),sha='a'.repeat(64);
const filters={status:'active',due:'all',through:'2026-11-18'};
const item={id:uuid(1),revision:2,sha256:sha,observedDate:'2026-11-15',dueDate:'2026-11-16',sourceReference:'letter',note:'Send report',
  job:{id:uuid(2),branchId:uuid(3),number:'J-1',name:'Roof',state:'active'},claim:{id:uuid(4),carrier:'Carrier',claimReference:'CL'},
  supplement:{id:uuid(5),title:'Flashing'},submission:{id:uuid(6),sha256:sha,editionId:uuid(7),editionRevision:1,submissionReference:'ED-2',
    submittedDate:'2026-11-14',status:'active',timeZone:'America/Chicago'},correspondenceRevision:3,correspondenceSha256:sha};
const check=(items,f=filters)=>verifyRequestPage({items,nextCursor:null},f,[uuid(3)],25,null);
test('office list verifies scope, selected conditions, due ordering and unique request identities',()=>{
  const undated={...item,id:uuid(9),dueDate:null};assert.equal(check([item,undated]).items.length,2);
  assert.throws(()=>check([undated,item]));assert.throws(()=>check([item,item]));assert.throws(()=>check([{...item,job:{...item.job,branchId:uuid(8)}}]));
  assert.throws(()=>check([undated],{...filters,due:'through'}));assert.throws(()=>check([item],{...filters,status:'withdrawn'}));
  assert.equal(check([undated],{...filters,due:'undated'}).items[0].id,undated.id);
});
test('queue sends inclusive cutoff and preserves opaque cursor text only for the selected page',()=>{
  const cursor='+/abc&def?';
  const q=new URL(requestQueuePath({...filters,due:'through'},cursor,5),'https://example.test').searchParams;
  assert.equal(q.get('dueThrough'),filters.through);assert.equal(q.get('cursor'),cursor);assert.equal(q.get('limit'),'5');
  assert.ok(!requestQueuePath(filters,null,25).includes('dueThrough'));assert.ok(!requestQueuePath(filters,null,25).includes('cursor'));
});
