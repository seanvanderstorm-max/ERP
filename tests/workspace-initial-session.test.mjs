import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';

const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const scope={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4),uid(5)],grants:['estimates:read']};
const json=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
const session=(s=scope,token='csrf')=>json({context:s,csrfToken:token});
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
const empty=()=>json({records:[],nextCursor:null});

test('concurrent initial list checks share a request but sequential lists check again',async()=>{
 let calls=0;const gate=deferred();
 const api=new WorkspaceApi(async url=>{if(url==='/auth/session'){calls++;return calls===1?gate.promise:session();}return empty();});
 const pending=Array.from({length:25},()=>api.estimates());
 gate.resolve(session());await Promise.all(pending);assert.equal(calls,1);
 await api.estimates();assert.equal(calls,2,'a later list must perform a fresh authority check');
});

test('a failed shared initial check is not cached and the next attempt retries',async()=>{
 let calls=0;const gate=deferred();const api=new WorkspaceApi(async url=>{
  if(url==='/auth/session'){calls++;return calls===1?gate.promise:session();}return empty();
 });
 const checks=[api.estimates(),api.fieldRecords()];gate.resolve(json({message:'Not available'}));
 // A malformed successful session response is also a rejected session check.
 const results=await Promise.allSettled(checks);assert.ok(results.every(r=>r.status==='rejected'&&r.reason.status===503));assert.equal(calls,1);
 assert.deepEqual(await api.estimates(),[]);assert.equal(calls,2);
});

test('shared authentication denial and network failure reject all callers and allow a fresh retry',async()=>{
 for(const failure of ['unauthorized','network']){
  let calls=0;const gate=deferred();const api=new WorkspaceApi(async url=>{
   if(url==='/auth/session'){calls++;return calls===1?gate.promise:session();}return empty();
  });
  const outcomes=Promise.allSettled([api.estimates(),api.fieldRecords()]);
  if(failure==='unauthorized')gate.resolve(new Response(JSON.stringify({message:'Sign in required'}),{status:401,headers:{'content-type':'application/json'}}));
  else gate.reject(Error('Synthetic network failure'));
  const results=await outcomes;assert.ok(results.every(r=>r.status==='rejected'&&r.reason.status===(failure==='unauthorized'?401:503)));assert.equal(calls,1);
  assert.deepEqual(await api.estimates(),[]);assert.equal(calls,2);
 }
});

test('clear aborts old initial checks and old cleanup cannot erase a newer in-flight check',async()=>{
 const gates=[deferred(),deferred()];let calls=0;
 const api=new WorkspaceApi(async url=>{if(url==='/auth/session')return gates[calls++].promise;return empty();});
 const old=api.estimates();api.clear();const current=api.estimates();
 gates[0].resolve(session());await assert.rejects(old,{status:401});
 const joined=api.fieldRecords();assert.equal(calls,2);
 gates[1].resolve(session());assert.deepEqual(await current,[]);assert.deepEqual(await joined,[]);assert.equal(calls,2);
});

test('multi-page final check starts independently after the last page, not from an older pending initial request',async()=>{
 const pendingInitial=deferred(),lastPage=deferred(),lastStarted=deferred();let calls=0;
 const api=new WorkspaceApi(async url=>{
  if(url==='/auth/session'){calls++;if(calls===1)return session();if(calls===2)return pendingInitial.promise;return session({...scope,branchIds:[uid(4)]});}
  const parsed=new URL(url,'http://localhost');
  if(parsed.pathname==='/v1/estimates'&&!parsed.searchParams.has('afterId'))return json({records:[{id:uid(10)}],nextCursor:uid(10)});
  if(parsed.pathname==='/v1/estimates'){lastStarted.resolve();return lastPage.promise;}
  return empty();
 });
 const multi=api.estimates();await lastStarted.promise;
 const other=api.fieldRecords();assert.equal(calls,2);
 lastPage.resolve(json({records:[{id:uid(11)}],nextCursor:null}));
 await assert.rejects(multi,{status:403});assert.equal(calls,3,'final scope check must be freshly requested');
 pendingInitial.resolve(session());assert.deepEqual(await other,[]);
});

test('normal session and mutation authorization never join an initial list request',async()=>{
 const gate=deferred();let calls=0,csrf;
 const api=new WorkspaceApi(async(url,options)=>{
  if(url==='/auth/session')return ++calls===1?gate.promise:session(scope,'fresh-mutation-token');
  if(options.method==='POST'){csrf=options.headers['x-csrf-token'];return json({record:{id:uid(20)}});}return empty();
 });
 const list=api.estimates();await api.create('customers',{displayName:'Customer'},'key');assert.equal(calls,2);assert.equal(csrf,'fresh-mutation-token');
 gate.resolve(session());assert.deepEqual(await list,[]);
});
