import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';
const scope={subject:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',tenantId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',entityId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',branchIds:['dddddddd-dddd-4ddd-8ddd-dddddddddddd'],grants:['customers:read','properties:read','jobs:read','jobs:create']};
const hash='a'.repeat(64),id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',manifest=[{count:1,digest:'b'.repeat(64)}],rows=[{sourceId:' 001 ',record:{branchId:scope.branchIds[0],customerId:id,propertyId:id,number:'01',name:'Roof',state:'draft'}}];
const response=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
test('planned job command uses fresh scoped CSRF and validates exact chunk receipt',async()=>{
 const calls=[],api=new WorkspaceApi(async(path,options)=>{calls.push({path,options});return path==='/auth/session'?response({context:scope,csrfToken:'fresh'}):response({kind:'jobs',chunkIndex:0,accepted:1,replayed:false,mappings:[{sourceId:' 001 ',destinationId:id}]});});
 const send=await api.beginPlannedJobImport(scope),result=await send(hash,manifest,0,rows);assert.equal(result.mappings[0].sourceId,' 001 ');assert.equal(calls[1].path,'/v1/bulk/import-planned-jobs');assert.equal(calls[1].options.headers['x-csrf-token'],'fresh');assert.deepEqual(JSON.parse(calls[1].options.body),{fileSha256:hash,manifest,chunkIndex:0,rows});api.clear();await assert.rejects(send(hash,manifest,0,rows),e=>e.status===401);
});
test('scope, malformed manifests, duplicate IDs, request size and wrong receipt fail closed',async()=>{
 let bad=false;const api=new WorkspaceApi(async(path)=>path==='/auth/session'?response({context:scope,csrfToken:'fresh'}):response({kind:'jobs',chunkIndex:bad?1:0,accepted:1,replayed:false,mappings:[{sourceId:' 001 ',destinationId:id}]}));
 await assert.rejects(api.beginPlannedJobImport({...scope,entityId:id}),e=>e.status===403);const send=await api.beginPlannedJobImport(scope);
 await assert.rejects(send(hash,[{count:2,digest:'b'.repeat(64)}],0,[...rows,...rows]),e=>e.status===400);await assert.rejects(send(hash,[{count:1,digest:'bad'}],0,rows),e=>e.status===400);await assert.rejects(send(hash,manifest,0,[{sourceId:'x',record:{value:'x'.repeat(210000)}}]),e=>e.status===400);bad=true;await assert.rejects(send(hash,manifest,0,rows),e=>e.status===503);
});
