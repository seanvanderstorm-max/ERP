import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {eventPin} from '../src/lib/collection-applications.mjs';
import {promiseCandidates,promiseMatchCommand,validFulfillment,validFulfillmentEvent} from '../src/lib/collection-promise-fulfillment.mjs';
import {validPromise} from '../src/lib/collection-promises.mjs';

const pin=(revision=1)=>({id:randomUUID(),revision,sha256:String(revision).repeat(64)});
const job={id:randomUUID(),branchId:randomUUID(),customerId:randomUUID()},stamp=e=>({event:e,actor:'Collector',createdAt:'2026-11-20T12:00:00Z'});
const o=pin(),original={...stamp(o),promisedBy:'Taylor',promisedCents:'9000',promiseDate:'2026-11-10',expectedDate:'2026-11-23',sourceKind:'conversation',sourceReference:'Telephone call',evidence:null};
const invoiceSource={kind:'external',sourceSystem:'QuickBooks',accountReference:'TX',invoiceReference:'Invoice-10',invoiceDate:'2026-10-01',invoiceCents:'100000'};
const invoice={...invoiceSource,source:invoiceSource,sourceId:randomUUID(),review:pin(2),balanceAsOf:'2026-11-01',sourceStatus:'externally_recorded'};
const promise={promiseId:o.id,jobId:job.id,branchId:job.branchId,customerId:job.customerId,original,current:original,invoice,
  payer:{payerIndex:1,payerName:'Taylor Desk',payerRole:'homeowner',assignedCents:'25000',outstandingCents:'20000'},dispute:null,status:'active',revision:1,sha256:o.sha256,financialEffect:'none',voided:null};
const source={kind:'external',sourceId:randomUUID(),reviewSha256:'f'.repeat(64)};
const application={sourceSystem:'QuickBooks',accountReference:'TX',invoiceReference:'Invoice-10',invoiceDate:'2026-10-01',invoiceCents:'100000',
  receiptReference:'Receipt-08',receiptTrace:'Trace-08',receiptDate:'2026-11-15',receiptCents:'9200',payerRole:'homeowner',payerName:'TAYLOR  DESK',
  applicationReference:'Application-001',applicationDate:'2026-11-16',appliedCents:'9100',sourceStatus:'externally_recorded',bankClearanceVerified:false};
const candidate={...application,source,matchedCents:'500',availableCents:'8600'},state={items:[],matchedCents:'0',remainingCents:'9000'};
test('requires the same invoice facts and normalized named payer, plus actual application date on or after the promise',()=>{
  const page=c=>({items:[c],nextCursor:null});
  assert.equal(promiseCandidates(page(candidate),'external',null,promise),true);
  for(const patch of [{payerName:'Someone else'},{payerRole:'other'},{accountReference:'Unrelated ledger'},{invoiceDate:'2026-10-02'},{invoiceCents:'99900'},{receiptDate:'2026-11-07',applicationDate:'2026-11-08'}])
    assert.equal(promiseCandidates(page({...candidate,...patch}),'external',null,promise),false);
  const form={action:'match_promise_receipt',amount:'86',sourceReference:'Checked posted allocation'},detail={promise,fulfillment:state,canMatchReceipt:true};
  assert.equal(promiseMatchCommand(detail,form,candidate).termsSha256,original.event.sha256);
  assert.throws(()=>promiseMatchCommand(detail,{...form,amount:'86.01'},candidate));
});
test('full and partial matches keep the promised terms while a correction restores that match amount only',()=>{
  const event=pin(2),data={matchId:event.id,promiseId:promise.promiseId,terms:original.event,source,application,amountCents:'9000',sourceReference:'Existing collection application'};
  const item={...data,...stamp(event),status:'recorded',voided:null},full={...promise,status:'fulfilled',revision:2,sha256:event.sha256,fulfillment:{items:[item],matchedCents:'9000',remainingCents:'0'}};
  assert.equal(validPromise(full,job),true);
  const raw={...event,action:'match_promise_receipt',data,actor:item.actor,createdAt:item.createdAt};assert.equal(validFulfillmentEvent(raw,full),true);
  const closed={...item,status:'voided',voided:{...stamp(pin(3)),reason:'Applied to another record',sourceReference:'Ledger entry 12'}},changed={...promise,revision:3,sha256:closed.voided.event.sha256,
    fulfillment:{items:[closed],matchedCents:'0',remainingCents:'9000'}};
  assert.equal(validPromise(changed,job),true);assert.equal(validFulfillment({...changed.fulfillment,remainingCents:'0'},changed),false);
  const partial={...item,amountCents:'5000'},balance={...promise,revision:2,sha256:event.sha256,fulfillment:{items:[partial],matchedCents:'5000',remainingCents:'4000'}};
  assert.equal(validPromise(balance,job),true);assert.equal(validFulfillment({...balance.fulfillment,matchedCents:'5500'},balance),false);
  assert.throws(()=>promiseMatchCommand({promise:balance,fulfillment:balance.fulfillment,canMatchReceipt:true},{action:'match_promise_receipt',amount:'1',sourceReference:'Duplicate'},candidate));
  assert.equal(eventPin(raw).id,item.matchId);
});
