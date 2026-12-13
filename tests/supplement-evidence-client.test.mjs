import test from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';
const ids=['40000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000002'];
const json=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
const ctx={subject:'a',tenantId:'b',entityId:'c',branchIds:[],grants:[]};
test('evidence pages follow bounded cursors and mutation uses session CSRF and stable command identity',async()=>{
 const calls=[];const api=new WorkspaceApi(async(url,opts)=>{calls.push({url,opts});if(url==='/auth/session')return json({context:ctx,csrfToken:'csrf'});if(url.startsWith('/v1/supplement-evidence?'))return json(url.includes('afterId=')?{items:[{id:ids[1]}],nextCursor:null}:{items:[{id:ids[0]}],nextCursor:ids[0]});if(url.includes('/versions'))return json(url.includes('afterVersion=1')?{versions:[{number:2}],nextVersion:null}:{versions:[{number:1}],nextVersion:1});return json({ok:true});});
 assert.equal((await api.supplementEvidence(ids[0])).length,2);assert.equal((await api.supplementEvidenceVersions(ids[0])).length,2);
 await api.saveSupplementEvidence({data:{title:'Observation'}},'stable-key',{id:ids[0],revision:4});const write=calls.at(-1);assert.equal(write.opts.method,'PATCH');assert.equal(write.opts.headers['idempotency-key'],'stable-key');assert.equal(write.opts.headers['if-match'],'4');assert.equal(write.opts.headers['x-csrf-token'],'csrf');assert.equal(write.opts.credentials,'same-origin');
});
test('evidence reads fail closed on repeated cursors and after session clear',async()=>{
 let requests=0;const loop=new WorkspaceApi(async()=>{requests++;return json({items:[],nextCursor:ids[0]});});await assert.rejects(loop.supplementEvidence(ids[0]),{status:503});assert.equal(requests,2);
 let respond;const api=new WorkspaceApi(()=>new Promise(resolve=>{respond=resolve;}));const pending=api.supplementEvidenceItem(ids[0]);api.clear();respond(json({id:ids[0]}));await assert.rejects(pending,{status:401});
});
