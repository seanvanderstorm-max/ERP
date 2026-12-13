import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';
import {checkTicket,checkTicketHistory,currentTicketPriority,ticketReferences,ticketValues} from '../src/lib/service-tickets.mjs';
import {WorkspaceApi} from '../src/lib/workspace-api.mjs';
const job={id:crypto.randomUUID(),branchId:crypto.randomUUID()},ticketId=crypto.randomUUID();
async function entry(kind,revision,previousSha256,values){
  const e={id:crypto.randomUUID(),ticketId,jobId:job.id,kind,revision,previousSha256,values,status:'open',actor:crypto.randomUUID(),createdAt:new Date().toISOString()};
  return {...e,sha256:await handoffReportHash(e)};
}
test('first ticket and later history pages bind the exact source, job and preceding revision',async()=>{
  const intake=await entry('intake',1,null,{subject:'Water at rear eave',priority:'routine'}),current=await entry('visit',2,intake.sha256,{date:'2026-01-01'});
  const ticket={id:ticketId,number:1,jobId:job.id,branchId:job.branchId,status:'open',revision:2,latestSha256:current.sha256,intake,current};
  assert.equal(await checkTicket(ticket,job),ticket);
  assert.equal(currentTicketPriority(ticket),'routine');
  assert.equal(currentTicketPriority({...ticket,effectivePriority:'urgent'}),'urgent');
  await assert.rejects(checkTicket({...ticket,effectivePriority:'unknown'},job));
  await checkTicketHistory({items:[current],nextBeforeRevision:2},ticket);
  await checkTicketHistory({items:[intake],nextBeforeRevision:null},ticket,current);
  await assert.rejects(checkTicket(ticket,{...job,branchId:'foreign'}));
  await assert.rejects(checkTicketHistory({items:[intake],nextBeforeRevision:null},ticket));
  await assert.rejects(checkTicketHistory({items:[{...current,values:{date:'changed'}}],nextBeforeRevision:2},ticket));
});
test('navigation can recover the original command separately for each ticket under the signed-in session',()=>{
  const api=new WorkspaceApi(),ctx={subject:'member',tenantId:'tenant',entityId:'entity'};
  const payload={expectedRevision:3,expectedSha256:'a'.repeat(64),values:{note:'Test note'}};
  const first=api.retainServiceWrite(ctx,job.id,ticketId,'exterior',payload,3);
  assert.equal(api.pendingServiceWrites(ctx,job.id)[0],first);
  assert.deepEqual(api.pendingServiceWrites({...ctx,subject:'another'},job.id),[]);
  assert.deepEqual(api.pendingServiceWrites(ctx,crypto.randomUUID()),[]);
  assert.throws(()=>api.retainServiceWrite(ctx,job.id,ticketId,'interior',payload),/Recover/);
  const intake=api.retainServiceWrite(ctx,job.id,null,'intake',{jobRevision:1,values:{subject:'Test'}});
  assert.notEqual(first.key,intake.key);
  api.finishServiceWrite(first);assert.deepEqual(api.pendingServiceWrites(ctx,job.id),[intake]);
  api.clear();assert.deepEqual(api.pendingServiceWrites(ctx,job.id),[]);
});
test('ticket input keeps optional data absent, accepts zero counts and limits references to the specified history kinds',()=>{
  const form={fields:[{key:'notes',label:'Notes',type:'textarea'},{key:'count',label:'Count',required:true,type:'integer'}]};
  assert.deepEqual(ticketValues(form,{count:'0',notes:'',other:12}),{count:0});
  assert.throws(()=>ticketValues(form,{count:'1.2'}),/whole number/);
  assert.throws(()=>ticketValues(form,{}),/count/);
  const records=[{kind:'pickup'},{kind:'return'},{kind:'request'}];
  assert.deepEqual(ticketReferences({referenceKinds:['pickup','return']},records),records.slice(0,2));
  assert.deepEqual(ticketReferences({referenceKind:'request'},records),records.slice(2));
});
