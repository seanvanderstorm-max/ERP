import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {eventPin} from '../src/lib/collection-applications.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
import {recordPromiseCommand,revisePromiseCommand,validPromiseCapacity,validPromiseDetail,validRevisionCapacity} from '../src/lib/collection-promises.mjs';

const job={id:randomUUID(),branchId:randomUUID(),customerId:randomUUID()},scope={jobId:job.id,branchId:job.branchId,customerId:job.customerId,financialEffect:'none'};
const origin={kind:'external',sourceSystem:'QuickBooks',accountReference:'TX',invoiceReference:'QB-11',invoiceDate:'2026-11-01',invoiceCents:'100000'};
const review={id:randomUUID(),revision:2,sha256:'f'.repeat(64)},invoice={...origin,sourceId:randomUUID(),source:origin,review,sourceStatus:'externally_recorded',balanceAsOf:'2026-11-10'};delete invoice.kind;
const payer={payerIndex:0,payerRole:'homeowner',payerName:'Sam Taylor',assignedCents:'25000',outstandingCents:'20000'},cap={invoice,payer,promisedCents:'12500',availableCents:'7500',dispute:null,canRecord:true};
const target={sourceId:invoice.sourceId,reviewSha256:review.sha256,payerIndex:0},today='2026-11-21';
const form={promisedBy:'Sam Taylor',amount:'75',promiseDate:'2026-11-20',expectedDate:'2026-12-06',sourceKind:'conversation',sourceReference:'Call log 17',attach:false};
test('a payer may promise against an unpaid invoice with no dispute, receipt, due-date inference or generated proof',()=>{
  assert.equal(validPromiseCapacity(cap,target,''),true);
  const c=recordPromiseCommand(cap,form,null,today);assert.equal(c.disputeId,null);assert.equal(c.evidence,null);assert.equal(c.promisedCents,'7500');assert.equal(c.expectedDate,'2026-12-06');
  assert.throws(()=>recordPromiseCommand(cap,{...form,amount:'75.01'},null,today));assert.throws(()=>recordPromiseCommand(cap,{...form,promiseDate:'2026-12-01'},null,today));
  assert.equal(validPromiseCapacity({...cap,availableCents:'7501'},target,''),false);
});
test('a linked dispute applies both capacities and its dated basis without reducing either invoice portion',()=>{
  const d={disputeId:randomUUID(),disputedDate:'2026-11-19'},linked={...cap,dispute:{disputeId:d.disputeId,amountCents:'7300',promisedCents:'2000',availableCents:'5300'}};
  assert.equal(validPromiseCapacity(linked,target,d.disputeId),true);
  assert.throws(()=>recordPromiseCommand(linked,form,d,today));assert.throws(()=>recordPromiseCommand(linked,{...form,amount:'15',promiseDate:'2026-11-18'},d,today));
  const c=recordPromiseCommand(linked,{...form,amount:'53',attach:true,evidence:{kind:'external_reference',reference:'Email 2',sha256:''}},d,today);
  assert.equal(c.disputeId,d.disputeId);assert.deepEqual(c.evidence,{kind:'external_reference',reference:'Email 2',sha256:null});assert.equal(payer.outstandingCents,'20000');
});
test('retains who made the original promise as distinct from the recorder and pins the full ledger source',async()=>{
  const cmd=recordPromiseCommand(cap,form,null,today),{action,invoiceSourceId,invoiceSha256,payerIndex,disputeId,...terms}=cmd,promiseId=randomUUID();
  const facts={promiseId,invoice,payer,dispute:null,terms},raw={...scope,id:promiseId,promiseId,action,revision:1,previousSha256:null,actor:'Office staff',createdAt:'2026-11-21T15:00:00Z',data:facts};
  const e={...raw,sha256:await handoffReportHash(raw)},original={...terms,event:eventPin(e),actor:e.actor,createdAt:e.createdAt};
  const p={...scope,promiseId,revision:1,sha256:e.sha256,invoice,payer,dispute:null,status:'active',original,current:original,voided:null};
  const report={promise:p,events:[e],canManage:true,canVoid:true};
  assert.equal(validPromiseDetail(report,job,promiseId),true);
  assert.equal(validPromiseDetail({...report,promise:{...p,current:{...p.current,promisedBy:'Different payer'}}},job,promiseId),false);
  assert.equal(validPromiseDetail(report,{...job,id:randomUUID()},promiseId),false);
});
test('renegotiation retains the original, consumes only replacement capacity and requires a changed amount or due date',async()=>{
  const {action,invoiceSourceId,invoiceSha256,payerIndex,disputeId,...terms}=recordPromiseCommand(cap,form,null,today),promiseId=randomUUID();
  const base={...scope,promiseId,actor:'Desk 1',createdAt:'2026-11-21T12:00:00Z'};
  const opening={...base,id:promiseId,action,revision:1,previousSha256:null,data:{promiseId,invoice,payer,dispute:null,terms}};
  const first={...opening,sha256:await handoffReportHash(opening)},orig={...terms,event:eventPin(first),actor:first.actor,createdAt:first.createdAt};
  const p={...scope,promiseId,revision:1,sha256:first.sha256,invoice,payer,dispute:null,status:'active',original:orig,current:orig,voided:null};
  const c={payerMaximumCents:'9000',disputeMaximumCents:null,maximumCents:'9000',minimumCents:'1',sourceCurrent:true},detail={promise:p,canRevise:true,revisionCapacity:c,canManage:true,canVoid:true,events:[first]};
  const f={...form,amount:'85',expectedDate:'2026-12-15',promiseDate:today,reason:'Extra week agreed.\nCustomer confirmed.',sourceReference:'Call record 21'};
  const cmd=revisePromiseCommand(detail,f,today);assert.equal(cmd.promisedCents,'8500');assert.equal(cmd.expectedSha256,first.sha256);
  assert.throws(()=>revisePromiseCommand(detail,{...f,amount:'90.01'},today));
  assert.throws(()=>revisePromiseCommand(detail,{...f,amount:'75',expectedDate:form.expectedDate},today));
  assert.throws(()=>revisePromiseCommand(detail,{...f,promiseDate:'2026-11-19'},today));
  const {action:secondAction,expectedRevision,expectedSha256,reason,...newTerms}=cmd,raw={...base,id:randomUUID(),action:secondAction,revision:2,previousSha256:expectedSha256,data:{prior:eventPin(first),terms:newTerms,reason}};
  const second={...raw,sha256:await handoffReportHash(raw)},current={...newTerms,event:eventPin(second),actor:second.actor,createdAt:second.createdAt},rev={...current,prior:eventPin(first),reason};
  const changed={...p,revision:2,sha256:second.sha256,current,revisions:{items:[rev]}};
  assert.equal(validPromiseDetail({...detail,promise:changed,events:[first,second]},job,promiseId),true);
  assert.equal(changed.original.promisedCents,'7500');assert.equal(changed.current.promisedCents,'8500');
  assert.equal(validPromiseDetail({...detail,promise:{...changed,original:current},events:[first,second]},job,promiseId),false);
  const stale={...detail,revisionCapacity:{...c,sourceCurrent:false,maximumCents:'7500'}};
  assert.equal(validRevisionCapacity(stale),true);assert.throws(()=>revisePromiseCommand(stale,f,today));
  assert.equal(revisePromiseCommand(stale,{...f,amount:'75'},today).expectedDate,f.expectedDate);
});
