import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkedDispatchPage,confirmDispatchScope,dispatchFilters,dispatchQuery} from '../src/lib/service-dispatch.mjs';
const scope={subject:'member',tenantId:'tenant',entityId:'entity',branchIds:['branch'],grants:['jobs:read']};
const filters={...dispatchFilters(new Date('2026-11-21T03:00:00Z')),asOf:'2026-11-20'};
const row={ticketId:crypto.randomUUID(),jobId:crypto.randomUUID(),branchId:'branch',ticketNumber:1,jobNumber:'R-1',jobName:'Service test',
  subject:'Leaks',status:'open',revision:3,latestSha256:'1'.repeat(64),effectivePriority:'urgent',onHold:true,assignee:'Pat',
  dueOn:'2026-11-19',dueSource:'weather_hold',visitOn:'2026-11-21',visitWindow:'Morning',visitSource:'rebook',maintenanceOn:null};
const response=(items,nextCursor=null)=>({asOf:filters.asOf,items,nextCursor});
test('dispatch uses a Texas calendar day, encodes each filter and respects an opaque page cursor',()=>{
  assert.equal(dispatchFilters(new Date('2026-11-21T03:00:00Z')).asOf,'2026-11-20');
  const url=new URL(dispatchQuery({...filters,priority:'urgent',due:'overdue'},'cursor+/',10),'https://example.test');
  assert.equal(url.pathname,'/v1/service-dispatch');
  assert.deepEqual(Object.fromEntries(url.searchParams),{status:'open',priority:'urgent',hold:'all',due:'overdue',asOf:filters.asOf,limit:'10',cursor:'cursor+/'});
});
test('dispatch pages match allowed branches, actual filters, date order and ticket identifiers independently of the job-local number',()=>{
  const later={...row,ticketId:crypto.randomUUID(),jobId:crypto.randomUUID(),dueOn:null,dueSource:null};
  const page=response([row,later]);
  assert.equal(checkedDispatchPage(page,filters,null,25,scope),page);
  for(const bad of [response([later,row]),response([row,row]),response([{...row,branchId:'other'}]),response([row],'repeat')]){
    assert.throws(()=>checkedDispatchPage(bad,filters,'repeat',25,scope));
  }
  const sub={...filters,priority:'urgent',hold:'held',due:'overdue'};
  assert.doesNotThrow(()=>checkedDispatchPage(response([row]),sub,null,10,scope));
  for(const item of [later,{...row,onHold:false},{...row,effectivePriority:'routine'},{...row,dueOn:filters.asOf}]){
    assert.throws(()=>checkedDispatchPage(response([item]),sub,null,10,scope));
  }
  assert.doesNotThrow(()=>checkedDispatchPage(response([]),filters,null,25,scope));
});
test('a membership change discards the dispatch response',async()=>{
  await assert.rejects(confirmDispatchScope({session:async()=>({...scope,grants:[]})},scope),e=>e.status===403);
});
