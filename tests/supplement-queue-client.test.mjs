import test from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';

test('supplement queue fetches one bounded same-origin page with an explicit cursor',async()=>{
 const calls=[],cursor='50000000-0000-4000-8000-000000000001';
 const api=new WorkspaceApi(async(url,opts)=>{calls.push({url,opts});return new Response(JSON.stringify({items:[],nextCursor:null}),{headers:{'content-type':'application/json'}});});
 await api.supplementQueue();await api.supplementQueue(cursor);
 assert.equal(calls.length,2);assert.equal(calls[0].url,'/v1/supplements/queue?limit=25');assert.equal(calls[1].url,'/v1/supplements/queue?limit=25&cursor='+cursor);
 assert.equal(calls[1].opts.credentials,'same-origin');assert.equal(calls[1].opts.cache,'no-store');
 assert.throws(()=>api.supplementQueue('bad cursor'),{status:400});
});

test('a cleared session discards a late supplement queue response',async()=>{
 let respond;const api=new WorkspaceApi(()=>new Promise(resolve=>{respond=resolve;}));
 const pending=api.supplementQueue();api.clear();respond(new Response(JSON.stringify({items:[{id:'private'}],nextCursor:null}),{headers:{'content-type':'application/json'}}));
 await assert.rejects(pending,{status:401});
});
