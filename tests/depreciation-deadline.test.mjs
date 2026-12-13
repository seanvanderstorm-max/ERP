import assert from 'node:assert/strict';
import test from 'node:test';
import {deadlineCommand,validDeadlineFacts,validDeadlineState} from '../src/lib/depreciation-deadline.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=n=>n.toString(16).padStart(64,'0');
const pin=n=>({id:id(n),revision:n,sha256:sha(n)});
const actor='Collector',createdAt='2026-11-14T03:00:00Z',noticeDate='2026-11-13',issuerName='Carrier desk',sourceReference='Extension letter';
const event=(n,action,deadlineDate,previous,reason)=>({...pin(n),actor,createdAt,action,data:{deadlineDate,previous,reason,noticeDate,issuerName,sourceReference}});
const view=e=>({...e.data,event:pin(e.revision),actor,createdAt,action:e.action});
const record=event(2,'record_deadline','2026-11-01',null,null),replace=event(3,'replace_deadline','2027-01-15',pin(2),'Extension granted');
const withdraw=event(4,'withdraw_deadline',null,pin(3),'Carrier rescinded date');
test('a source can report a passed deadline, but a notice cannot be dated after its Chicago record date',()=>{
  assert.ok(validDeadlineFacts(record.action,record.data,createdAt));
  assert.equal(validDeadlineFacts(record.action,{...record.data,noticeDate:'2026-11-14'},createdAt),false);
  assert.equal(validDeadlineFacts(record.action,{...record.data,deadlineDate:null},createdAt),false);
  assert.equal(validDeadlineFacts(record.action,{...record.data,issuerName:''},createdAt),false);
});
test('replacement and withdrawal retain the original and link to the exact intervening notice',()=>{
  const ev=[record,replace,withdraw],history=ev.map(view);
  assert.ok(validDeadlineState({current:null,history},ev));
  assert.equal(validDeadlineState({current:history[1],history},ev),false);
  assert.equal(validDeadlineState({current:null,history:[history[0],{...history[1],sourceReference:'Other'},history[2]]},ev),false);
  assert.equal(validDeadlineState({current:null,history:[history[0],history[2]]}),false);
  const fresh=event(5,'record_deadline','2027-07-01',null,null);
  assert.ok(validDeadlineState({current:view(fresh),history:[...history,view(fresh)]},[...ev,fresh]));
  assert.equal(validDeadlineState(null,ev),false);
});
test('command pins an active notice and preserves unknown after a withdrawal',()=>{
  const report={revision:3,sha256:replace.sha256,file:{},canManageDeadline:true,filingDeadline:{current:view(replace)}};
  const form={action:'withdraw_deadline',deadlineSha256:replace.sha256,issuerName,noticeDate,sourceReference,reason:'Retracted by carrier'};
  assert.deepEqual(deadlineCommand(report,form,noticeDate),{action:form.action,expectedRevision:3,expectedSha256:replace.sha256,issuerName,noticeDate,sourceReference,reason:form.reason,deadlineSha256:replace.sha256});
  assert.throws(()=>deadlineCommand(report,{...form,deadlineSha256:record.sha256},noticeDate));
  assert.throws(()=>deadlineCommand({...report,canManageDeadline:false},form,noticeDate));
});
