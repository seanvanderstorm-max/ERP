import test from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';

test('evidence queue requests one filtered page with canonical cursor and date',async()=>{
 const calls=[],cursor='50000000-0000-4000-8000-000000000001';
 const api=new WorkspaceApi(async(url,opts)=>{calls.push({url,opts});return new Response(JSON.stringify({items:[],nextCursor:null}),{headers:{'content-type':'application/json'}});});
 await api.evidenceQueue();await api.evidenceQueue({cursor,status:'needed',through:'2027-02-28'});
 assert.equal(calls[0].url,'/v1/supplement-evidence/queue?limit=25');
 assert.equal(calls[1].url,'/v1/supplement-evidence/queue?limit=25&status=needed&through=2027-02-28&cursor='+cursor);
 assert.equal(calls[1].opts.credentials,'same-origin');assert.equal(calls[1].opts.cache,'no-store');
 assert.throws(()=>api.evidenceQueue({cursor:'bad'}),{status:400});
 assert.throws(()=>api.evidenceQueue({status:'approved'}),{status:400});
 assert.throws(()=>api.evidenceQueue({through:'2027-02-30'}),{status:400});
});
test('clearing a session discards a late evidence queue response',async()=>{
 let respond;const api=new WorkspaceApi(()=>new Promise(resolve=>{respond=resolve;}));
 const pending=api.evidenceQueue();api.clear();respond(new Response(JSON.stringify({items:[{id:'private'}],nextCursor:null}),{headers:{'content-type':'application/json'}}));await assert.rejects(pending,{status:401});
});
