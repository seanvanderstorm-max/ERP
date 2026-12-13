import test from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';

test('workspace search sends private query in a CSRF-protected bounded body',async()=>{
 const calls=[],cursor='50000000-0000-4000-8000-000000000001';
 const context={subject:'subject',tenantId:'tenant',entityId:'entity',branchIds:[],grants:[]};
 const api=new WorkspaceApi(async(url,opts)=>{calls.push({url,opts});return new Response(JSON.stringify(url==='/auth/session'?{context,csrfToken:'test-csrf'}:{items:[],nextCursor:null}),{headers:{'content-type':'application/json'}});});
 await api.workspaceSearch('  A%_B  ','jobs',cursor);await api.workspaceSearch('Acme','customers');await api.workspaceSearchRecord('jobs',cursor);
 assert.equal(calls[1].url,'/v1/workspace-search');assert.equal(calls[1].opts.method,'POST');assert.equal(calls[1].opts.headers['x-csrf-token'],'test-csrf');assert.deepEqual(JSON.parse(calls[1].opts.body),{query:'A%_B',kind:'jobs',limit:25,cursor});
 assert.equal(calls[1].opts.credentials,'same-origin');assert.equal(calls[1].opts.cache,'no-store');assert.equal(calls[3].url,'/v1/workspace-search');assert.deepEqual(JSON.parse(calls[3].opts.body),{query:'Acme',kind:'customers',limit:25});
 assert.equal(calls[4].url,'/v1/workspace-search/jobs/'+cursor);assert.ok(calls.every(c=>!c.url.includes('Acme')&&!c.url.includes('A%25')));
 assert.throws(()=>api.workspaceSearch('a','jobs'),{status:400});assert.throws(()=>api.workspaceSearch('abcd','unsupported'),{status:400});assert.throws(()=>api.workspaceSearch('abcd','jobs','bad'),{status:400});assert.throws(()=>api.workspaceSearchRecord('unsupported',cursor),{status:400});
 await api.workspaceSearch('123 Main','properties');await api.workspaceSearchRecord('properties',cursor);
 assert.deepEqual(JSON.parse(calls.at(-2).opts.body),{query:'123 Main',kind:'properties',limit:25});assert.equal(calls.at(-1).url,'/v1/workspace-search/properties/'+cursor);
});
test('a cleared session discards a late workspace search response',async()=>{
 let respond;const context={subject:'subject',tenantId:'tenant',entityId:'entity',branchIds:[],grants:[]};const api=new WorkspaceApi(url=>url==='/auth/session'?Promise.resolve(new Response(JSON.stringify({context,csrfToken:'test-csrf'}),{headers:{'content-type':'application/json'}})):new Promise(resolve=>{respond=resolve;}));const pending=api.workspaceSearch('Acme','customers');while(!respond)await new Promise(resolve=>setTimeout(resolve,0));api.clear();respond(new Response(JSON.stringify({items:[{id:'private'}],nextCursor:null}),{headers:{'content-type':'application/json'}}));await assert.rejects(pending,{status:401});
});
