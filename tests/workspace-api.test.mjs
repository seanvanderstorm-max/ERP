import {test} from 'node:test';
import assert from 'node:assert/strict';
const context={subject:'synthetic',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[],grants:['jobs:create']};

test('workspace client uses same-origin cookies and in-memory CSRF without browser persistence',async()=>{
  const {WorkspaceApi}=await import('../src/lib/workspace-api.mjs');
  const calls=[];const fetcher=async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify(url==='/auth/session'?{context,csrfToken:'in-memory-csrf'}:{record:{id:'10000000-0000-4000-8000-000000000010'}}),{status:200,headers:{'content-type':'application/json'}});};
  const api=new WorkspaceApi(fetcher);await api.session();await api.create('customers',{displayName:'Synthetic client'},'fixed-retry-key');
  const call=calls.at(-1);assert.equal(call.url,'/v1/operating-records/customers');assert.equal(call.options.credentials,'same-origin');assert.equal(call.options.cache,'no-store');assert.equal(call.options.headers['x-csrf-token'],'in-memory-csrf');assert.equal(call.options.headers['idempotency-key'],'fixed-retry-key');
  assert.deepEqual(JSON.parse(call.options.body),{displayName:'Synthetic client'});
});

test('cleared sessions cannot publish a late JSON response',async()=>{
  const {WorkspaceApi}=await import('../src/lib/workspace-api.mjs');let resolveBody,started;
  const readStarted=new Promise(resolve=>started=resolve);
  const api=new WorkspaceApi(async()=>({ok:true,status:200,headers:new Headers({'content-type':'application/json'}),json(){started();return new Promise(resolve=>resolveBody=resolve);}}));
  const pending=api.list('jobs');await readStarted;api.clear();resolveBody({records:[{name:'stale private record'}],nextCursor:null});
  await assert.rejects(pending,e=>e.status===401);assert.equal(JSON.stringify(api),'{}');
});

test('workspace client distinguishes authentication, conflict and non-API failure without sample fallback',async()=>{
  const {WorkspaceApi}=await import('../src/lib/workspace-api.mjs');
  for(const status of [401,403,409,503]){
    const api=new WorkspaceApi(async()=>new Response(JSON.stringify({error:'REJECTED',message:'Safe API error'}),{status,headers:{'content-type':'application/json'}}));
    await assert.rejects(api.list('jobs'),e=>e.status===status);
  }
  const html=new WorkspaceApi(async()=>new Response('<html>sample app</html>',{status:200,headers:{'content-type':'text/html'}}));
  await assert.rejects(html.session(),e=>e.status===503);
  const calls=[];const api=new WorkspaceApi(async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify(url==='/auth/session'?{context,csrfToken:'csrf'}:{}),{headers:{'content-type':'application/json'}});});
  await api.edit('jobs','10000000-0000-4000-8000-000000000010',{name:'Reviewed edit'},7);assert.equal(calls.at(-1).options.headers['if-match'],'"7"');
  await api.retire('10000000-0000-4000-8000-000000000010',{id:'10000000-0000-4000-8000-000000000011',revision:2});assert.equal(calls.at(-1).options.headers['content-type'],undefined);
  assert.throws(()=>api.list('../../secrets'));
  assert.throws(()=>api.upload('10000000-0000-4000-8000-000000000010',{name:'屋根.pdf',type:'application/pdf',size:12},'retry'),e=>e.status===400);
});

test('an account switch cannot submit the previous workspace draft into a new company',async()=>{
  const {WorkspaceApi}=await import('../src/lib/workspace-api.mjs');let identity=context;const methods=[];
  const api=new WorkspaceApi(async(_path,options)=>{methods.push(options.method);return new Response(JSON.stringify({context:identity,csrfToken:'memory-only'}),{headers:{'content-type':'application/json'}});});
  await api.session();identity={...context,subject:'another-account',tenantId:'20000000-0000-4000-8000-000000000001'};
  await assert.rejects(api.create('customers',{displayName:'Private prior-company draft'},'same-draft-key'),e=>e.status===401);assert.deepEqual(methods,['GET','GET']);
});
