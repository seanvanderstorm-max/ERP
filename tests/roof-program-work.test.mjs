import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyProgramPage} from '../src/lib/roof-program-work.mjs';

test('program queue preserves date ordering, distinguishes undated work, and validates scope and evidence before rendering',()=>{
  const ctx={branchIds:[crypto.randomUUID()]},opts={program:'warranty',asOf:'2025-05-30',kind:'all',due:'all',limit:2,cursor:null};
  const base={kind:'registration_due',id:crypto.randomUUID(),dueOn:'2025-05-29',dueStatus:'overdue',owner:'Desk',summary:'Registration pending',
    branchId:ctx.branchIds[0],sectionId:crypto.randomUUID(),sectionName:'East roof',sectionNumber:2,propertyId:crypto.randomUUID(),
    sourceJobId:crypto.randomUUID(),viewJobId:crypto.randomUUID(),sourceJobNumber:'TX-4',sourceEventId:crypto.randomUUID(),sourceSha256:'a'.repeat(64)};
  const undated={...base,id:crypto.randomUUID(),dueOn:null,dueStatus:'undated'};
  const page={program:'warranty',asOf:opts.asOf,kinds:{registration_due:'File registration'},items:[base,undated],nextCursor:'next'};
  verifyProgramPage(page,ctx,opts);
  for(const wrong of [{program:'agreements'},{items:[undated,base]},{items:[base,base]},{items:[{...base,branchId:crypto.randomUUID()}],nextCursor:null},
    {items:[{...base,dueStatus:'today'}],nextCursor:null},{items:[{...base,sourceSha256:'invalid'}],nextCursor:null}]){
    assert.throws(()=>verifyProgramPage({...page,...wrong},ctx,opts));
  }
  assert.throws(()=>verifyProgramPage(page,ctx,{...opts,kind:'other'}));
  assert.throws(()=>verifyProgramPage(page,ctx,{...opts,due:'upcoming'}));
  assert.throws(()=>verifyProgramPage(page,ctx,{...opts,cursor:'next'}));
});
