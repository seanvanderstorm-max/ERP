import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';

const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const scope={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['leads:read']};
const digest='a'.repeat(64),json=data=>new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
const row=n=>({id:uid(100+n),tenantId:scope.tenantId,entityId:scope.entityId,branchId:scope.branchIds[0],revision:1,title:`Roof lead ${n}`,dueDate:'2026-11-03'});
function fixture(total,{alterPage,alterCheck,calls=[]}={}){
 const rows=Array.from({length:total},(_,i)=>row(i));
 const api=new WorkspaceApi(async(url,options)=>{
  calls.push({url,options});if(url==='/auth/session')return json({context:scope,csrfToken:'private-csrf'});
  if(url==='/v1/leads-catalog/check'){assert.equal(options.method,'POST');assert.equal(options.headers['x-csrf-token'],'private-csrf');assert.deepEqual(JSON.parse(options.body),{});const check={scope,catalogFingerprint:digest};return json(alterCheck?alterCheck(check):check);}
  const parsed=new URL(url,'http://localhost');assert.equal(parsed.pathname,'/v1/leads-catalog');assert.equal(parsed.searchParams.get('limit'),'500');
  const cursor=parsed.searchParams.get('cursor'),start=cursor?rows.findIndex(r=>r.id===cursor)+1:0,records=rows.slice(start,start+500);
  const page={records,nextCursor:start+500<rows.length?records.at(-1).id:null,catalogFingerprint:digest,scope};return json(alterPage?alterPage(page,start):page);
 });return {api,calls};
}
test('lead catalog loads 2,101 rows and verifies the last page before returning',async()=>{
 const {api,calls}=fixture(2101),records=await api.leads();assert.equal(records.length,2101);assert.equal(records.at(-1).id,uid(2200));assert.equal(records.at(-1).dueDate,'2026-11-03');assert.equal(calls.filter(c=>c.url.startsWith('/v1/leads-catalog?')).length,5);assert.equal(calls.at(-1).url,'/v1/leads-catalog/check');
});
test('lead catalog checks even an empty result',async()=>{const {api,calls}=fixture(0);assert.deepEqual(await api.leads(),[]);assert.equal(calls.at(-1).url,'/v1/leads-catalog/check');});
test('malformed, changed, repeated, revoked, or wrongly scoped pages never return partial leads',async()=>{
 const cases=[
  p=>({...p,nextCursor:undefined}),p=>({...p,catalogFingerprint:'bad'}),p=>({...p,nextCursor:uid(9999)}),
  p=>({...p,records:[p.records[1],p.records[0],...p.records.slice(2)]}),
  p=>({...p,records:[{...p.records[0],tenantId:uid(9)},...p.records.slice(1)]}),
  p=>({...p,records:[{...p.records[0],entityId:uid(9)},...p.records.slice(1)]}),
  p=>({...p,records:[{...p.records[0],branchId:uid(9)},...p.records.slice(1)]}),
  p=>({...p,records:[{...p.records[0],revision:0},...p.records.slice(1)]}),
  p=>({...p,scope:{...scope,grants:[]}}),
  (p,start)=>start?({...p,catalogFingerprint:'b'.repeat(64)}):p,
  (p,start)=>start?({...p,records:[row(499),...p.records]}):p
 ];
 for(const alterPage of cases)await assert.rejects(fixture(501,{alterPage}).api.leads(),e=>[403,409,503].includes(e.status));
});
test('final check rejects changed, unauthorized or malformed catalogs',async()=>{
 for(const [alterCheck,status] of [[x=>({...x,catalogFingerprint:'b'.repeat(64)}),409],[x=>({...x,scope:{...scope,branchIds:[]}}),403],[x=>({...x,catalogFingerprint:'oops'}),503],[x=>({...x,catalogFingerprint:undefined}),503]])await assert.rejects(fixture(1,{alterCheck}).api.leads(),{status});
});
test('a session clear during the final check discards loaded leads',async()=>{
 let finish,started;const startedCheck=new Promise(r=>started=r);
 const api=new WorkspaceApi(async(url)=>{if(url==='/auth/session')return json({context:scope,csrfToken:'csrf'});if(url==='/v1/leads-catalog/check'){started();return new Promise(r=>finish=()=>r(json({scope,catalogFingerprint:digest})));}return json({records:[row(0)],nextCursor:null,catalogFingerprint:digest,scope});});
 const pending=api.leads();await startedCheck;api.clear();finish();await assert.rejects(pending,{status:401});
});
