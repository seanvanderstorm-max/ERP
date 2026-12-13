import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';
const scope={subject:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',tenantId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',entityId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',branchIds:['dddddddd-dddd-4ddd-8ddd-dddddddddddd'],grants:['jobs:read','jobs:create','customers:read','properties:read']};
const customerId='11111111-1111-4111-8111-111111111111',propertyId='22222222-2222-4222-8222-222222222222';
const row={branchId:scope.branchIds[0],customerId,propertyId};
const response=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
test('relationship review sends only requested IDs, validates indexes and scope, and rechecks access',async()=>{
 const calls=[],api=new WorkspaceApi(async(path,options)=>{calls.push({path,options});return path==='/auth/session'?response({context:scope,csrfToken:'fresh'}):response({scope,kind:'jobs',results:[{index:0,status:'ready'}]});});
 const request=await api.beginBulkRelationshipReview(scope,'jobs');assert.equal((await request.send([row]))[0].status,'ready');await request.finish();
 assert.equal(calls[1].path,'/v1/bulk/review-relationships');assert.equal(calls[1].options.headers['x-csrf-token'],'fresh');assert.deepEqual(JSON.parse(calls[1].options.body),{kind:'jobs',rows:[row]});assert.equal(calls.length,3);
});
test('relationship review fails closed on malformed requests, reordered or duplicated results and changed access',async()=>{
 let context=scope,reply={scope,kind:'jobs',results:[{index:0,status:'ready'},{index:1,status:'unavailable'}]},calls=0;
 const api=new WorkspaceApi(async(path)=>{calls++;return path==='/auth/session'?response({context,csrfToken:'fresh'}):response(reply);});
 await assert.rejects(api.beginBulkRelationshipReview({...scope,entityId:customerId},'jobs'),e=>e.status===403);
 const request=await api.beginBulkRelationshipReview(scope,'jobs');
 await assert.rejects(request.send([{...row,name:'secret'}]),e=>e.status===400);await assert.rejects(request.send(Array.from({length:501},()=>row)),e=>e.status===400);
 reply={scope,kind:'jobs',results:[{index:0,status:'ready'},{index:0,status:'ready'}]};await assert.rejects(request.send([row,row]),e=>e.status===503);
 reply={scope,kind:'jobs',results:[{index:1,status:'ready'},{index:0,status:'unavailable'}]};await assert.rejects(request.send([row,row]),e=>e.status===503);
 reply={scope,kind:'jobs',results:[{index:0,status:'ready'}]};await assert.rejects(request.send([row,row]),e=>e.status===503);
 reply={scope:{...scope,grants:['jobs:read']},kind:'jobs',results:[{index:0,status:'ready'}]};await assert.rejects(request.send([row]),e=>e.status===403);
 context={...scope,grants:['jobs:read']};await assert.rejects(request.finish(),e=>e.status===403);
 api.clear();await assert.rejects(request.send([row]),e=>e.status===401);assert.ok(calls>0);
});
