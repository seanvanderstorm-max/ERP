import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';

const job='10000000-0000-4000-8000-000000000010',branch='10000000-0000-4000-8000-000000000003',customer='10000000-0000-4000-8000-000000000011',property='10000000-0000-4000-8000-000000000012';
const context={subject:'synthetic',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[branch],grants:['jobs:read','jobs:update']};
const payload={branchId:branch,customerId:customer,propertyId:property};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});

test('identity check sends a scoped advisory request with CSRF and exact job revision',async()=>{
 const calls=[],api=new WorkspaceApi(async(url,options)=>{calls.push({url,options});return url==='/auth/session'?json({context,csrfToken:'memory-only'}):json({status:'retained_dependency',revision:3,advisory:true});});
 const result=await api.jobIdentityCheck(job,{...payload,ignored:'not sent'},3);
 assert.equal(result.status,'retained_dependency');const call=calls.at(-1);
 assert.equal(call.url,`/v1/operating-records/jobs/${job}/identity-check`);assert.equal(call.options.method,'POST');assert.equal(call.options.headers['if-match'],'"3"');assert.equal(call.options.headers['x-csrf-token'],'memory-only');assert.equal(call.options.credentials,'same-origin');assert.deepEqual(JSON.parse(call.options.body),payload);
 assert.equal(calls.length,2,'One session verification and one read-only check only');
});

test('identity check fails closed on malformed response and preserves stale revision errors',async()=>{
 for(const response of [{status:'allowed_at_check',revision:4,advisory:true},{status:'unknown',revision:3,advisory:true},{status:'allowed_at_check',revision:3,advisory:false}]){
  const api=new WorkspaceApi(async(url)=>url==='/auth/session'?json({context,csrfToken:'memory-only'}):json(response));
  await assert.rejects(api.jobIdentityCheck(job,payload,3),e=>e.status===503);
 }
 const api=new WorkspaceApi(async(url)=>url==='/auth/session'?json({context,csrfToken:'memory-only'}):json({error:'REVISION_CONFLICT',message:'Job changed'},409));
 await assert.rejects(api.jobIdentityCheck(job,payload,3),e=>e.status===409&&e.code==='REVISION_CONFLICT');
 await assert.rejects(api.jobIdentityCheck(job,payload,0),e=>e.status===400);
});

test('a session change discards a late identity check result',async()=>{
 let resolveCheck,started;const entered=new Promise(resolve=>{started=resolve;});
 const api=new WorkspaceApi(async(url)=>{if(url==='/auth/session')return json({context,csrfToken:'memory-only'});started();return new Promise(resolve=>{resolveCheck=resolve;});});
 const pending=api.jobIdentityCheck(job,payload,3);await entered;api.clear();resolveCheck(json({status:'allowed_at_check',revision:3,advisory:true}));
 await assert.rejects(pending,e=>e.status===401);
});
