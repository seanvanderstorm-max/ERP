import test from 'node:test';
import assert from 'node:assert/strict';
import {exceptionEvidenceType,validExceptionPage} from '../src/lib/wip-controller-exceptions.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),job={id:id(2)},b=id(1),d='2026-01-04',o='2026-01-03',root='/v1/jobs/'+job.id+'/wip-workpaper',item=root+'/reconciling-items/'+id(3),h='a'.repeat(64);
const row={key:h,kind:'reconciling_item',status:'open',jobId:job.id,jobName:'East roof',jobNumber:'R-4',cutoff:d,originCutoff:o,owner:'Texas controller desk',dueDate:d,amountCents:'1537',decision:'Request the corrected entry.',source:{id:id(6),revision:1,sha256:h,apiPath:item+'/revisions/1'},apiPath:item};
const f={branch:b,cutoff:d,status:'open',kind:'all',unassigned:false,owner:'CoNTroller  DESK'},page={branchId:b,cutoff:d,items:[row],nextAfterKey:null,financialEffect:'none'};
test('cutoff, normalized named owner and real source stay associated with a carried item',()=>{
  assert.ok(validExceptionPage(page,f));assert.equal(validExceptionPage({...page,items:[{...row,owner:'Different desk'}]},f),false);
  assert.equal(validExceptionPage({...page,items:[{...row,source:{...row.source,apiPath:'/v1/jobs/'+id(9)+'/wip-workpaper/reconciling-items/'+id(3)+'/revisions/1'}}]},f),false);
  assert.equal(validExceptionPage(page,{...f,status:'resolved'}),false);assert.ok(validExceptionPage({...page,items:[]},{...f,unassigned:true,owner:''}));
});
test('a queued correction opens the retained forecast or ceiling edition for the exact selected job and date',()=>{
  const source={...row.source,apiPath:root+'/forecasts/'+d+'/revisions/1'},ceiling=root+'/measurements/'+d+'/completion-ceiling';
  assert.equal(exceptionEvidenceType({...row,originCutoff:d,kind:'cost_basis',source,apiPath:source.apiPath+'/cost-basis'},job),'forecast');
  assert.equal(exceptionEvidenceType({...row,originCutoff:d,kind:'completion_ceiling',source,apiPath:ceiling},job),'forecast');
  assert.equal(exceptionEvidenceType({...row,originCutoff:d,kind:'completion_ceiling',source:{...source,apiPath:ceiling+'/revisions/1'},apiPath:ceiling},job),'ceiling');
  assert.equal(exceptionEvidenceType({...row,originCutoff:o,kind:'completion_ceiling',source,apiPath:ceiling},job),null);
});
