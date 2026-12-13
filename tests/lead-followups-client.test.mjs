import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';

const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const scope={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['leads:read']};
const record={id:uid(8),title:'Call owner',dueDate:'2026-11-02',nextAction:'Arrange inspection'};
const good={asOf:'2026-11-03',scope,counts:{overdue:1,dueToday:0},records:[record],hasMore:false};
const json=data=>new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});

test('lead follow-ups fetch one scoped, bounded local-date queue',async()=>{
 let call;const api=new WorkspaceApi(async url=>{call=url;return json(good);});
 assert.deepEqual(await api.leadFollowups('2026-11-03',scope),good);
 assert.equal(call,'/v1/lead-followups?through=2026-11-03&limit=10');
});
test('follow-up queue rejects bad dates, malformed rows, changed access and misleading totals',async()=>{
 const bad=[
  [{...good,asOf:'2026-11-04'},503], [{...good,scope:{...scope,branchIds:[uid(9)]}},403],
  [{...good,counts:{overdue:0,dueToday:0}},503],[{...good,hasMore:true},503],[{...good,counts:{overdue:11,dueToday:0},records:[],hasMore:true},503],
  [{...good,counts:{overdue:1,dueToday:11},records:Array.from({length:10},(_,i)=>({...record,id:uid(20+i),dueDate:'2026-11-03'})),hasMore:true},503],
  [{...good,records:[{...record,dueDate:'2026-11-04'}]},503],[{...good,records:[{...record,id:'bad'}]},503],
  [{...good,counts:{overdue:2,dueToday:0},records:[record,record]},503],
  [{...good,records:[{...record,title:'',nextAction:''}]},503]
 ];
 for(const [value,status] of bad){const api=new WorkspaceApi(async()=>json(value));await assert.rejects(api.leadFollowups('2026-11-03',scope),{status});}
 await assert.rejects(new WorkspaceApi(async()=>json(good)).leadFollowups('2026-02-30',scope),{status:400});
});
test('a cleared session discards a late follow-up queue response',async()=>{
 let finish;const api=new WorkspaceApi(()=>new Promise(resolve=>{finish=()=>resolve(json(good));}));
 const result=api.leadFollowups('2026-11-03',scope);api.clear();finish();await assert.rejects(result,{status:401});
});
