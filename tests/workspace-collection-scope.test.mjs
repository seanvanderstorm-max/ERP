import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';
import {collectionPendingScope,newCollectionPending,armCollectionPending,readCollectionPending} from '../src/lib/claim-collection-pending.mjs';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const grants=['jobs:read','claims:read','claims:write','claim-collections:read','claim-collections:write'];
const account={subject:id(1),tenantId:id(2),entityId:id(3),branchIds:[id(4)],grants};
const claim={id:id(5),jobId:id(6)};
const payload={payer:'private payer',amountCents:12345};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
function environment(){
  const state={account,token:'token-a',requests:[],writes:0};
  const api=new WorkspaceApi(async(path,options)=>{
    if(path==='/auth/session')return json({context:state.account,csrfToken:state.token});
    state.requests.push({path,...options});
    if(options.headers['x-csrf-token']!==state.token)return json({message:'Invalid CSRF token'},403);
    state.writes++;return json({id:id(8)});
  });
  return {api,state};
}
const status=code=>error=>error.status===code;

test('a bound command sends with its captured CSRF token and revision',async()=>{
  const {api,state}=environment();const command=await api.beginCollectionObservationSave(account,id(4));
  await command.send(payload,'request-key',{id:id(8),revision:3});
  assert.equal(state.writes,1);assert.equal(state.requests[0].method,'PATCH');
  assert.equal(state.requests[0].headers['x-csrf-token'],'token-a');
  assert.equal(state.requests[0].headers['if-match'],'3');
  assert.equal(state.requests[0].headers['idempotency-key'],'request-key');
});

test('a session switch during marker creation cannot dispatch the old payload and retains its marker',async t=>{
  const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const old=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:storage});
  t.after(()=>{if(old)Object.defineProperty(globalThis,'sessionStorage',old);else delete globalThis.sessionStorage;});
  const {api,state}=environment(),command=await api.beginCollectionObservationSave(account,id(4));
  const scope=await collectionPendingScope(account,claim);
  const makingMarker=newCollectionPending(scope,{requestKey:id(9),record:null,claimRevision:1});
  api.clear();state.account={...account,subject:id(10)};state.token='token-b';await api.session();
  const marker=await makingMarker;armCollectionPending(scope,marker);
  await assert.rejects(command.send(payload,id(9),null),status(401));
  assert.equal(state.requests.length,0);assert.equal(state.writes,0);assert.deepEqual(readCollectionPending(scope),marker);
  assert.equal([...map].flat().join(' ').includes('private payer'),false);
});

test('a branch, grant, or token change prevents dispatch before any request',async()=>{
  for(const change of [s=>{s.account={...account,branchIds:[id(11)]};},s=>{s.account={...account,grants:grants.slice(0,-1)};},s=>{s.token='rotated';}]){
    const {api,state}=environment(),command=await api.beginCollectionObservationSave(account,id(4));
    change(state);await api.session();await assert.rejects(command.send(payload,'key',null),status(403));
    assert.equal(state.requests.length,0);assert.equal(state.writes,0);
  }
});

test('a silently replaced cookie cannot authorize the captured token',async()=>{
  const {api,state}=environment(),command=await api.beginCollectionObservationSave(account,id(4));
  state.account={...account,subject:id(10)};state.token='token-b';
  await assert.rejects(command.send(payload,'key',null),status(403));
  assert.equal(state.requests[0].headers['x-csrf-token'],'token-a');assert.equal(state.writes,0);
});

test('a sender requires the expected branch and all collection permissions',async()=>{
  const {api,state}=environment();
  await assert.rejects(api.beginCollectionObservationSave(account,id(11)),status(403));
  state.account={...account,grants:grants.slice(0,-1)};
  await assert.rejects(api.beginCollectionObservationSave(state.account,id(4)),status(403));
  assert.equal(state.requests.length,0);
});
