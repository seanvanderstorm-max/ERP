import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';

const job='10000000-0000-4000-8000-000000000010',claim='10000000-0000-4000-8000-000000000011',next='10000000-0000-4000-8000-000000000012';
const context={subject:'synthetic',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[],grants:['claims:read','claims:write','jobs:read']};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
test('claim lists and retained versions follow bounded cursors',async()=>{
 const api=new WorkspaceApi(async url=>{const u=new URL(url,'http://localhost');if(u.pathname.endsWith('/versions'))return json(u.searchParams.get('afterVersion')==='0'?{records:[{number:1}],nextVersion:1}:{records:[{number:2}],nextVersion:null});return json(u.searchParams.has('afterId')?{records:[{id:next}],nextCursor:null}:{records:[{id:claim}],nextCursor:next});});
 assert.deepEqual((await api.claims(job)).map(r=>r.id),[claim,next]);assert.deepEqual((await api.claimVersions(claim)).map(r=>r.number),[1,2]);
 const malformed=new WorkspaceApi(async()=>json({records:[],nextVersion:-1}));await assert.rejects(malformed.claimVersions(claim),e=>e.status===503);
});
test('claim create and update use CSRF, stable idempotency and the current revision',async()=>{
 const calls=[],api=new WorkspaceApi(async(url,options)=>{calls.push({url,options});return url==='/auth/session'?json({context,csrfToken:'memory-only'}):json({record:{id:claim,jobId:job,revision:1}});});
 const data={carrier:'Test carrier',claimReference:'OBS-1',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''};
 await api.saveClaim({jobId:job,jobRevision:2,data},'create-key');let c=calls.at(-1);assert.equal(c.url,'/v1/claims');assert.equal(c.options.method,'POST');assert.equal(c.options.headers['x-csrf-token'],'memory-only');assert.equal(c.options.headers['idempotency-key'],'create-key');assert.deepEqual(JSON.parse(c.options.body),{jobId:job,jobRevision:2,data});
 await api.saveClaim({data},'edit-key',{id:claim,revision:3});c=calls.at(-1);assert.equal(c.url,'/v1/claims/'+claim);assert.equal(c.options.method,'PATCH');assert.equal(c.options.headers['if-match'],'3');assert.equal(c.options.headers['idempotency-key'],'edit-key');
 assert.throws(()=>api.saveClaim({data},'',null),e=>e.status===400);
});
test('claim responses from a cleared session are discarded',async()=>{
 let resolveResponse,entered;const started=new Promise(resolve=>entered=resolve);const api=new WorkspaceApi(async()=>{entered();return new Promise(resolve=>resolveResponse=resolve);});const pending=api.claims(job);await started;api.clear();resolveResponse(json({records:[{id:claim}],nextCursor:null}));await assert.rejects(pending,e=>e.status===401);
});
