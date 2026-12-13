import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolutionCommand,validResolutionDetail,validResolutionEvent,validResolutionState} from '../src/lib/collection-dispute-resolution.mjs';
import {validPromiseCapacity} from '../src/lib/collection-promises.mjs';

const pin=n=>({id:randomUUID(),revision:n,sha256:String(n).repeat(64)}),proof={kind:'external_reference',reference:'Memorandum',sha256:null},stamp=e=>({event:e,actor:'Collector',createdAt:'2026-11-20T12:00:00Z'});
const d={disputeId:randomUUID(),disputedDate:'2026-11-05',amountCents:'17500',revision:1,sha256:'e'.repeat(64),status:'open'};
const p=pin(2),facts={resolutionId:p.id,disposition:'company_concession',amountCents:'7500',resolvedDate:'2026-11-09',reason:'Observed agreement',sourceReference:'Call 31',evidence:proof};
const settled={...facts,...stamp(p),reopenedCents:'0',remainingResolvedCents:'7500',reopenings:[]};
test('a partial resolution and reopening release only the stated payer portion and preserve the original evidence',()=>{
  const s={items:[settled],resolvedCents:'7500',remainingCents:'10000'},detail={dispute:{...d,resolution:s},resolution:s,reopenAvailableCents:'5000',canResolve:true,canReopen:true};
  assert.equal(validResolutionDetail(detail),true);
  const form={action:'reopen_resolution',resolutionId:p.id,amount:'25',date:'2026-11-12',reason:'Revised agreement',sourceReference:'Letter 33',evidence:proof};
  const c=resolutionCommand(detail,form,'2026-11-20');assert.equal(c.resolutionSha256,p.sha256);
  assert.throws(()=>resolutionCommand(detail,{...form,amount:'50.01'},'2026-11-20'));
  const newer=pin(3),v={reopenId:newer.id,resolutionId:p.id,resolutionSha256:p.sha256,reopenedDate:c.reopenedDate,reason:c.reason,sourceReference:c.sourceReference,amountCents:c.amountCents,evidence:proof};
  const revised={items:[{...settled,reopenedCents:'2500',remainingResolvedCents:'5000',reopenings:[{...v,...stamp(newer)}]}],resolvedCents:'5000',remainingCents:'12500'};
  assert.equal(validResolutionState(revised,d),true);assert.equal(validResolutionEvent({...newer,action:'reopen_resolution',actor:'Collector',createdAt:'2026-11-20T12:00:00Z',data:v},{...d,resolution:revised}),true);
  assert.equal(validResolutionState({...revised,remainingCents:'10000'},d),false);assert.equal(settled.reason,'Observed agreement');
});
test('a whole resolution closes its dispute; an earlier promise can exceed the revised contested balance without increasing the available amount',()=>{
  const row={...settled,amountCents:'17500',remainingResolvedCents:'17500'},s={items:[row],resolvedCents:'17500',remainingCents:'0'};
  assert.equal(validResolutionState(s,{...d,status:'resolved'}),true);assert.equal(validResolutionState(s,d),false);
  const source={kind:'external',sourceSystem:'Accounting',accountReference:'TX',invoiceReference:'INV',invoiceDate:'2026-11-01',invoiceCents:'100000'},invoice={source,...source,sourceId:randomUUID(),review:pin(2),balanceAsOf:'2026-11-02',sourceStatus:'externally_recorded'};
  const payer={payerIndex:0,payerName:'A',payerRole:'carrier',assignedCents:'20000',outstandingCents:'18000'},c={invoice,payer,canRecord:false,promisedCents:'8000',availableCents:'10000',
    dispute:{disputeId:d.disputeId,amountCents:'17500',remainingDisputedCents:'2500',promisedCents:'8000',availableCents:'0'}};
  const target={sourceId:invoice.sourceId,payerIndex:0,reviewSha256:invoice.review.sha256};assert.equal(validPromiseCapacity(c,target,d.disputeId),true);
  assert.equal(validPromiseCapacity({...c,dispute:{...c.dispute,availableCents:'2500'}},target,d.disputeId),false);
});
