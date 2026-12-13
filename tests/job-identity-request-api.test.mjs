import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';
const job='10000000-0000-4000-8000-000000000010',record='10000000-0000-4000-8000-000000000011',next='10000000-0000-4000-8000-000000000012';
const context={subject:'synthetic',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[],grants:['job-identity:read','job-identity:write','job-identity:review']};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});

test('identity request client follows list and version cursors without silently truncating history',async()=>{
 const calls=[],api=new WorkspaceApi(async url=>{calls.push(url);const u=new URL(url,'http://localhost');if(u.pathname.endsWith('/versions'))return json(u.searchParams.get('afterVersion')==='0'?{records:[{number:1}],nextVersion:1}:{records:[{number:2}],nextVersion:null});return json(u.searchParams.has('afterId')?{records:[{id:next}],nextCursor:null}:{records:[{id:record}],nextCursor:next});});
 assert.deepEqual((await api.jobIdentityRequests(job)).records.map(r=>r.id),[record,next]);assert.deepEqual((await api.jobIdentityRequestVersions(record)).records.map(r=>r.number),[1,2]);assert.equal(calls.length,4);
});

test('review sends the exact request hash and stable retry identity with current CSRF and revision',async()=>{
 const calls=[],api=new WorkspaceApi(async(url,options)=>{calls.push({url,options});return url==='/auth/session'?json({context,csrfToken:'memory-only'}):json({record:{id:record},versionId:next});});
 const payload={reason:'Independent exact request review',sha256:'a'.repeat(64)};
 await api.jobIdentityRequestCommand('review',payload,'same-command',{id:record,revision:7});
 const call=calls.at(-1);assert.equal(call.url,`/v1/job-identity-requests/${record}/review`);assert.equal(call.options.method,'POST');assert.equal(call.options.headers['if-match'],'7');assert.equal(call.options.headers['idempotency-key'],'same-command');assert.equal(call.options.headers['x-csrf-token'],'memory-only');assert.deepEqual(JSON.parse(call.options.body),payload);
 await api.jobIdentityRequestCommand('apply',payload,'apply-command',{id:record,revision:7});
 const apply=calls.at(-1);assert.equal(apply.url,`/v1/job-identity-requests/${record}/apply`);assert.equal(apply.options.headers['if-match'],'7');assert.equal(apply.options.headers['idempotency-key'],'apply-command');assert.deepEqual(JSON.parse(apply.options.body),payload);
 assert.throws(()=>api.jobIdentityRequestCommand('unknown',payload,'forbidden',{id:record,revision:7}),e=>e.status===400);
 assert.throws(()=>api.jobIdentityRequestCommand('review',payload,'',{id:record,revision:7}),e=>e.status===400);
});

test('malformed pagination fails closed and session changes discard late private history',async()=>{
 const broken=new WorkspaceApi(async()=>json({records:[],nextVersion:-1}));await assert.rejects(broken.jobIdentityRequestVersions(record),e=>e.status===503);
 let resolveHistory,started;const entered=new Promise(resolve=>{started=resolve;});const api=new WorkspaceApi(async()=>{started();return new Promise(resolve=>{resolveHistory=resolve;});});
 const pending=api.jobIdentityRequests(job);await entered;api.clear();resolveHistory(json({records:[{id:record}],nextCursor:null}));await assert.rejects(pending,e=>e.status===401);
});
