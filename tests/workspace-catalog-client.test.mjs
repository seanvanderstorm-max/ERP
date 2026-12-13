import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';

const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const digest='a'.repeat(64);
const scope={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['jobs:read','customers:read','properties:read']};
const response=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
const record=(n,type='jobs')=>({id:uid(100+n),tenantId:scope.tenantId,entityId:scope.entityId,revision:1,...(type==='jobs'?{branchId:scope.branchIds[0],name:`Roof ${n}`,number:`JOB-${n}`,state:'draft'}:type==='customers'?{displayName:`Customer ${n}`}:{customerId:uid(50),addressLine1:`${n} Test Way`,city:'Austin',stateCode:'TX',postalCode:'78701'})});
function catalog(total,{kind='jobs',alter,session=scope,calls=[]}={}){
 const all=Array.from({length:total},(_,i)=>record(i,kind));
 return new WorkspaceApi(async (url,opts)=>{
  calls.push({url,opts});if(url==='/auth/session')return response({context:session,csrfToken:'test-csrf'});
  const u=new URL(url,'http://local'),cursor=u.searchParams.get('cursor'),start=cursor?all.findIndex(r=>r.id===cursor)+1:0;
  assert.ok(u.pathname===`/v1/workspace-catalog/${kind}`);const limit=Number(u.searchParams.get('limit'));assert.ok(limit===500||limit===1);
  const records=all.slice(start,start+limit),nextCursor=start+limit<all.length?records.at(-1).id:null;
  const page={records,nextCursor,scope,catalogFingerprint:digest};return response(alter?alter(page,{start,calls}):page);
 });
}

test('base catalogs exhaust more than 2,000 records per kind with safe progress and current scope',async()=>{
 for(const kind of ['customers','properties','jobs']){
  const calls=[],progress=[],api=catalog(2001,{kind,calls});const rows=await api.list(kind,{expectedScope:{...scope,branchIds:[scope.branchIds[0].toUpperCase()],grants:[...scope.grants].reverse()},onProgress:n=>progress.push(n)});
  assert.equal(rows.length,2001);assert.equal(rows.at(-1).id,uid(2100));assert.deepEqual(progress,[500,1000,1500,2000,2001]);assert.equal(calls.length,5);
 }
});

test('base catalog traverses 5,001 rows without an arbitrary page cap',async()=>{
 const calls=[],api=catalog(5001,{calls});const rows=await api.list('jobs',{expectedScope:scope});assert.equal(rows.length,5001);assert.equal(rows.at(-1).name,'Roof 5000');assert.equal(calls.length,11);
});

test('base catalog fails closed on malformed, repeated or inconsistent pages and never returns partial rows',async()=>{
 const cases=[
  p=>({...p,nextCursor:undefined}),
  p=>({...p,catalogFingerprint:undefined}),
  p=>({...p,catalogFingerprint:'bad'}),
  p=>({...p,nextCursor:'not-a-uuid'}),
  p=>({...p,records:[],nextCursor:uid(100)}),
  p=>({...p,nextCursor:uid(9999)}),
  p=>({...p,records:[p.records[1],p.records[0],...p.records.slice(2)]}),
  p=>({...p,records:[{...p.records[0],tenantId:uid(77)},...p.records.slice(1)]}),
  p=>({...p,records:[{...p.records[0],entityId:uid(77)},...p.records.slice(1)]}),
  p=>({...p,records:[{...p.records[0],branchId:uid(77)},...p.records.slice(1)]}),
  p=>({...p,scope:{...p.scope,branchIds:[uid(77)]}}),
 ];
 for(const alter of cases)await assert.rejects(catalog(501,{alter}).list('jobs',{expectedScope:scope}),e=>[403,503].includes(e.status));
 const repeat=catalog(501,{alter:(p,{start})=>start?{...p,records:[record(499),...p.records],nextCursor:null}:p});await assert.rejects(repeat.list('jobs',{expectedScope:scope}),{status:503});
});

test('scope revocation or later failure does not return a partial catalog',async()=>{
 const changed=catalog(501,{alter:(p,{start})=>start?{...p,scope:{...scope,grants:scope.grants.filter(g=>g!=='jobs:read')}}:p});await assert.rejects(changed.list('jobs',{expectedScope:scope}),{status:403});
 const modified=catalog(501,{alter:(p,{start})=>start?{...p,catalogFingerprint:'b'.repeat(64)}:p});await assert.rejects(modified.list('jobs',{expectedScope:scope}),{status:409});
 let page=0;const api=new WorkspaceApi(async()=>{if(++page===1)return response({records:Array.from({length:500},(_,i)=>record(i)),nextCursor:record(499).id,scope,catalogFingerprint:digest});return new Response(JSON.stringify({message:'Denied'}),{status:403,headers:{'content-type':'application/json'}});});await assert.rejects(api.list('jobs',{expectedScope:scope}),{status:403});
});

test('session clearing aborts an in-flight catalog request and suppresses partial progress',async()=>{
 let started;const api=new WorkspaceApi((_url,{signal})=>new Promise((_resolve,reject)=>{started=true;signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});}));const pending=api.list('jobs',{expectedScope:scope});while(!started)await new Promise(r=>setTimeout(r,0));api.clear();await assert.rejects(pending,{status:401});
});

test('canceling a bootstrap aborts its catalog request',async()=>{
 let started;const controller=new AbortController(),api=new WorkspaceApi((_url,{signal})=>new Promise((_resolve,reject)=>{started=true;signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});}));const pending=api.list('jobs',{expectedScope:scope,signal:controller.signal});while(!started)await new Promise(r=>setTimeout(r,0));controller.abort();await assert.rejects(pending,{status:499});
});

test('late responses from canceled requests cannot publish progress or completion',async()=>{
 const controller=new AbortController();let finish,progress=0,complete=0;
 const api=new WorkspaceApi(()=>new Promise(resolve=>{finish=()=>resolve(response({records:[],nextCursor:null,scope,catalogFingerprint:digest}));}));
 const pending=api.list('jobs',{expectedScope:scope,signal:controller.signal,onProgress:()=>progress++,onComplete:()=>complete++});controller.abort();finish();await assert.rejects(pending,{status:499});assert.equal(progress,0);assert.equal(complete,0);
});

test('completed catalogs receive one scoped cross-kind final check before publishing',async()=>{
 const fingerprints={jobs:digest,customers:digest};let calls=0;
 const make=alter=>new WorkspaceApi(async(url,opts)=>{if(url==='/auth/session')return response({context:scope,csrfToken:'csrf'});calls++;assert.equal(url,'/v1/workspace-catalog/check');assert.equal(opts.method,'POST');assert.equal(opts.headers['x-csrf-token'],'csrf');assert.deepEqual(JSON.parse(opts.body),{kinds:['jobs','customers']});return response(alter?alter({scope,fingerprints}):{scope,fingerprints});});
 const api=make();await api.session();await api.recheckCatalogs({expectedScope:scope,fingerprints});assert.equal(calls,1);
 for(const [alter,status] of [[x=>({...x,fingerprints:{...x.fingerprints,jobs:'b'.repeat(64)}}),409],[x=>({...x,scope:{...scope,branchIds:[]}}),403],[x=>({...x,fingerprints:{jobs:digest}}),503],[x=>({...x,fingerprints:{...x.fingerprints,properties:digest}}),503],[x=>({...x,fingerprints:{...x.fingerprints,jobs:'bad'}}),503]]){const bad=make(alter);await bad.session();await assert.rejects(bad.recheckCatalogs({expectedScope:scope,fingerprints}),{status});}
 await api.recheckCatalogs({expectedScope:scope,fingerprints:{}});assert.equal(calls,6);
});
