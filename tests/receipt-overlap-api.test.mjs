import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';
const scope={subject:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',tenantId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',entityId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',branchIds:['dddddddd-dddd-4ddd-8ddd-dddddddddddd'],grants:['jobs:read','jobs:create']};
const response=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
test('receipt review checks scope, sends only selected opaque IDs and validates response',async()=>{
 const calls=[],api=new WorkspaceApi(async(path,options)=>{calls.push({path,options});return path==='/auth/session'?response({context:scope,csrfToken:'fresh'}):response({scope,kind:'jobs',results:[{sourceId:' 001 ',status:'possible_match'}]});});
 const request=await api.beginReceiptOverlapReview(scope,'jobs'),result=await request.send([' 001 ']);await request.finish();assert.equal(result[0].status,'possible_match');
 assert.equal(calls[1].path,'/v1/bulk/review-receipt-overlaps');assert.equal(calls[1].options.headers['x-csrf-token'],'fresh');assert.deepEqual(JSON.parse(calls[1].options.body),{kind:'jobs',sourceIds:[' 001 ']});assert.equal(calls.length,3);
});
test('receipt review fails closed on changed access, invalid IDs and invalid replies',async()=>{
 let context=scope,reply={scope,kind:'jobs',results:[{sourceId:'a',status:'no_visible_match'}]};
 const api=new WorkspaceApi(async(path)=>path==='/auth/session'?response({context,csrfToken:'fresh'}):response(reply));
 await assert.rejects(api.beginReceiptOverlapReview({...scope,entityId:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'},'jobs'),e=>e.status===403);
 const request=await api.beginReceiptOverlapReview(scope,'jobs');await assert.rejects(request.send(['a','a']),e=>e.status===400);
 reply={scope,kind:'jobs',results:[{sourceId:'b',status:'possible_match'}]};await assert.rejects(request.send(['a']),e=>e.status===503);
 reply={scope:{...scope,grants:['jobs:read']},kind:'jobs',results:[{sourceId:'a',status:'possible_match'}]};await assert.rejects(request.send(['a']),e=>e.status===403);
 context={...scope,grants:['jobs:read']};await assert.rejects(request.finish(),e=>e.status===403);
 api.clear();await assert.rejects(request.send(['a']),e=>e.status===401);
});
test('10,000 IDs need only twenty batches and two session requests',async()=>{
 let sessions=0,batches=0;const api=new WorkspaceApi(async(path,options)=>{if(path==='/auth/session'){sessions++;return response({context:scope,csrfToken:'fresh'});}batches++;const input=JSON.parse(options.body);return response({scope,kind:input.kind,results:input.sourceIds.map(sourceId=>({sourceId,status:'no_visible_match'}))});});
 const request=await api.beginReceiptOverlapReview(scope,'jobs');for(let i=0;i<20;i++)await request.send(Array.from({length:500},(_,j)=>String(i*500+j)));await request.finish();
 assert.equal(sessions,2);assert.equal(batches,20);
});

test('review rejects more than 500 IDs and oversized encoded bodies locally',async()=>{
 let calls=0;const api=new WorkspaceApi(async(path)=>{calls++;return response({context:scope,csrfToken:'fresh'});});
 const request=await api.beginReceiptOverlapReview(scope,'jobs');
 await assert.rejects(request.send(Array.from({length:501},(_,i)=>String(i))),e=>e.status===400);
 await assert.rejects(request.send(Array.from({length:100},(_,i)=>String(i)+'\u0001'.repeat(500))),e=>e.status===400);
 assert.equal(calls,1,'invalid batches must not be sent to the server');
});
