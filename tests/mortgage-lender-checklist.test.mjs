import test from 'node:test';
import assert from 'node:assert/strict';
import {checklistCommand,validChecklistChange,validLenderChecklist,verifyChecklistSource} from '../src/lib/mortgage-lender-checklist.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=n=>String(n).repeat(64),today='2026-11-20';
const pin=e=>({id:e.id,revision:e.revision,sha256:e.sha256}),meta={actor:'collector',createdAt:'2026-11-20T20:00:00Z'};
const request=(n,name,dueDate)=>({...meta,id:id(n),revision:n,sha256:sha(n),action:'request_document',
  data:{itemId:id(n),documentName:name,ownerName:'Owner',requestedDate:'2026-11-15',dueDate,sourceReference:'Letter 2'}});
const complete=(e,n)=>({...meta,id:id(n),revision:n,sha256:sha(n),action:'complete_document',data:{itemId:e.id,requestSha256:e.sha256,
  completedDate:'2026-11-18',evidence:{kind:'external_reference',reference:'Mail log',sha256:null}}});
const first=request(2,'Contract','2026-11-19'),second=request(3,'W-9',null),received=complete(second,4);
const item=e=>({...e.data,request:pin(e),originalRequest:pin(e),status:'outstanding',overdue:Boolean(e.data.dueDate&&e.data.dueDate<today),latestRevision:null,completion:null});
const completed={...item(second),status:'completed',overdue:false,completion:{...meta,completedDate:received.data.completedDate,evidence:received.data.evidence,event:pin(received)}};
const state={asOfDate:today,timeZone:'America/Chicago',items:[item(first),completed],openCount:1,overdueCount:1,completedCount:1};
const report={case:{},revision:4,sha256:sha(4),documentChecklist:state,canManageChecklist:true};
test('office-day overdue counts include only outstanding items past a known due date',()=>{
  assert.ok(validLenderChecklist(state));
  assert.ok(verifyChecklistSource(state,[first,second,received]));
  assert.equal(verifyChecklistSource({...state,items:[{...item(first),ownerName:'Different desk'},completed]},[first,second,received]),false);
  assert.equal(validLenderChecklist({...state,overdueCount:2}),false);
  assert.equal(validLenderChecklist({...state,items:[{...item(first),overdue:false},completed]}),false);
  const dueToday=request(5,'Photos',today);
  assert.ok(validLenderChecklist({...state,items:[...state.items,item(dueToday)],openCount:2}));
});
test('completion and revision require the current request, row-specific sources and real calendar dates',()=>{
  const current=item(first),target={action:'complete_document',completedDate:'2026-11-18',evidence:{kind:'external_reference',reference:'Desk scan',sha256:''}};
  assert.equal(checklistCommand(report,target,current).itemId,first.id);
  assert.equal(checklistCommand(report,target,current).requestSha256,first.sha256);
  assert.throws(()=>checklistCommand(report,{...target,completedDate:'2026-11-14'},current));
  assert.throws(()=>checklistCommand(report,{...target,completedDate:'2026-11-21'},current));
  assert.throws(()=>checklistCommand(report,target,completed));
  const revise={action:'revise_document_request',ownerName:'Lender desk',dueDate:'',reason:'Lender requested a new copy',sourceReference:'Second letter'};
  assert.equal(checklistCommand(report,revise,current).dueDate,null);
  const unknown=checklistCommand(report,{action:'request_document',documentName:'Photos',ownerName:'Roofer',requestedDate:'',dueDate:'',sourceReference:'Phone log'});
  assert.equal(unknown.dueDate,null);assert.equal(unknown.requestedDate,null);
  assert.ok(validChecklistChange(received));
  assert.equal(validChecklistChange({...received,data:{...received.data,requestSha256:null}}),false);
});
