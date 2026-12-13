import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';
const owner='10000000-0000-4000-8000-000000000010',doc='10000000-0000-4000-8000-000000000011',version='10000000-0000-4000-8000-000000000012';
const context={subject:'synthetic',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[],grants:['documents:read','documents:upload']};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
test('rescan sends exact owner, version, current revision and stable command identity with fresh CSRF',async()=>{
 const calls=[],api=new WorkspaceApi(async(url,options)=>{calls.push({url,options});return url==='/auth/session'?json({context,csrfToken:'session-only'}):json({document:{id:doc,revision:3},version:{id:version,number:3}});});
 for(const type of ['jobs','inspections']){
  await api.rescan(owner,{id:doc,revision:2},{id:version},'same-key',type);const {url,options}=calls.at(-1);
  assert.equal(url,`/v1/${type}/${owner}/documents/${doc}/versions/${version}/rescan`);assert.equal(options.method,'POST');assert.equal(options.headers['if-match'],'"2"');assert.equal(options.headers['idempotency-key'],'same-key');assert.equal(options.headers['x-csrf-token'],'session-only');assert.deepEqual(JSON.parse(options.body),{});
 }
 assert.throws(()=>api.rescan(owner,{id:doc,revision:0},{id:version},'key'),e=>e.status===400);
 assert.throws(()=>api.rescan(owner,{id:doc,revision:1},{id:version},''),e=>e.status===400);
 assert.throws(()=>api.rescan(owner,{id:doc,revision:1},{id:version},'key','unknown'),e=>e.status===400);
});
