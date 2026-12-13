import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {allowedQueueKinds,queueSourcePath,validQueueRow,verifyQueuePage} from '../src/lib/collection-followup-queue.mjs';

const branchId=randomUUID(),jobId=randomUUID(),claimId=randomUUID(),recordId=randomUUID(),ctx={branchIds:[branchId],grants:['jobs:read','claim-collections:read','claims:read','billing:read']};
const filters={branchId,asOfDate:'2026-11-12',kind:'all',status:'due_or_overdue',owner:''};
const row={jobId,jobName:'Uninsured flat roof',jobNumber:'TX-314',claimId:null,kind:'dispute',actionKind:'dispute_followup',recordId,actionId:recordId,
  source:{id:randomUUID(),revision:2,sha256:'f'.repeat(64)},dueDate:'2026-11-11',ownerName:'Controller',title:'Request source worksheet',sourceReference:'Email 9',
  amountCents:'15000',status:'overdue',daysOverdue:1};row.apiPath=queueSourcePath(row);
test('reopens an uninsured job dispute only at its exact source and checks both comparison date and branch permissions',()=>{
  const p={...filters,owner:null,availableKinds:allowedQueueKinds(ctx),items:[row],nextCursor:'opaque',financialEffect:'none'};
  assert.equal(verifyQueuePage(p,filters,1,null,ctx),true);assert.equal(verifyQueuePage(p,filters,1,'opaque',ctx),false);
  assert.equal(verifyQueuePage(p,filters,1,null,{...ctx,branchIds:[randomUUID()]}),false);
  assert.equal(validQueueRow({...row,apiPath:'/v1/other-branch'},filters),false);assert.equal(validQueueRow({...row,daysOverdue:0},filters),false);
  assert.deepEqual(allowedQueueKinds({...ctx,grants:['claim-collections:read','jobs:read','billing:read']}),['dispute','promise']);
});
test('sends mortgage and depreciation rows back to the proper claim and preserves unknown amounts and ownership',()=>{
  const def={...row,kind:'depreciation',actionKind:'depreciation_deficiency',claimId,recordId:randomUUID(),actionId:randomUUID(),dueDate:filters.asOfDate,status:'due_today',daysOverdue:0,ownerName:null,amountCents:null};
  def.apiPath=queueSourcePath(def);assert.equal(validQueueRow(def,filters),true);
  const mortgage={...def,kind:'mortgage_case',actionKind:'mortgage_document',recordId:randomUUID()};mortgage.apiPath=queueSourcePath(mortgage);
  assert.match(mortgage.apiPath,new RegExp('/held-checks/'+mortgage.recordId+'/mortgage-case$'));assert.equal(validQueueRow(mortgage,filters),true);
  assert.equal(validQueueRow({...mortgage,apiPath:def.apiPath},filters),false);
  assert.equal(validQueueRow(def,{...filters,status:'overdue'}),false);
});
