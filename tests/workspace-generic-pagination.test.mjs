import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';

const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const json=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
const rows=Array.from({length:2101},(_,i)=>({id:uid(i+1)}));
const scope={subject:uid(40001),tenantId:uid(40002),entityId:uid(40003),branchIds:[uid(40004),uid(40005)],grants:['estimates:read','documents:read']};
function source(path,alter,changeScope){
 const calls=[];let sessions=0;const api=new WorkspaceApi(async url=>{
  if(url==='/auth/session')return json({context:++sessions===1?scope:changeScope?.(scope)??scope,csrfToken:'synthetic'});
  const parsed=new URL(url,'http://local');calls.push(parsed);assert.equal(parsed.pathname,path);assert.equal(parsed.searchParams.get('limit'),'100');
  const cursor=parsed.searchParams.get('afterId'),start=cursor?rows.findIndex(r=>r.id===cursor)+1:0;
  const records=rows.slice(start,start+100),page={records,nextCursor:start+100<rows.length?records.at(-1).id:null};
  return json(alter?alter(page,start):page);
 });return {api,calls};
}
test('business records and evidence selectors load beyond 2,000 without losing the last option',async()=>{
 const job=uid(50000),doc=uid(50001);
 for(const [path,read] of [
  ['/v1/estimates',api=>api.estimates()],
  ['/v1/payables',api=>api.payableRecords()],
  ['/v1/field/sources',api=>api.fieldSources()],
  [`/v1/jobs/${job}/documents`,api=>api.documents(job)],
  [`/v1/jobs/${job}/documents/${doc}/versions`,api=>api.versions(job,doc)]
 ]){
  const {api,calls}=source(path),result=await read(api);
  assert.equal(result.length,2101);assert.equal(result.at(-1).id,uid(2101));assert.equal(calls.length,22);
 }
});
test('malformed, repeated or regressing pages fail closed instead of returning partial records',async()=>{
 for(const alter of [
  p=>({...p,nextCursor:undefined}),p=>({...p,nextCursor:'invalid'}),
  p=>({...p,records:[],nextCursor:uid(1)}),p=>({...p,nextCursor:uid(999)}),
  p=>({...p,records:[p.records[0],p.records[0]]}),
  (p,start)=>start?({...p,records:[rows[start-1],...p.records]}):p,
  p=>({...p,records:[...p.records,{id:uid(9999)}]})
 ])await assert.rejects(source('/v1/estimates',alter).api.estimates(),{status:503});
});
test('session clearing during a later page discards all previously fetched records',async()=>{
 let resolvePage,started;const wait=new Promise(resolve=>started=resolve);let count=0;
 const api=new WorkspaceApi(async url=>{if(url==='/auth/session')return json({context:scope,csrfToken:'synthetic'});if(++count===1)return json({records:rows.slice(0,100),nextCursor:uid(100)});started();return new Promise(resolve=>resolvePage=resolve);});
 const pending=api.estimates();await wait;api.clear();resolvePage(json({records:[rows[100]],nextCursor:null}));await assert.rejects(pending,{status:401});
});
test('a lasting change to branch access or grants rejects a multi-page result',async()=>{
 for(const change of [s=>({...s,branchIds:s.branchIds.slice(0,1)}),s=>({...s,grants:['documents:read']})]){
  const {api}=source('/v1/estimates',null,change);await assert.rejects(api.estimates(),{status:403});
 }
});
