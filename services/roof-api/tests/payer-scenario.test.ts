import {test} from 'node:test';
import assert from 'node:assert/strict';
import {illustrativePayerScenario} from '../src/claim-collections/payer-scenario.js';

const input=()=>({debtorReference:'customer-1',invoiceReference:'invoice-1',invoiceCents:'3000000',pendingSupplementCents:'400000',receipts:[{receiptReference:'carrier-1',payerReference:'carrier',payerRole:'carrier' as const,reportedStage:'reported_received' as const,reportedAmountCents:'2500000',proposedAllocationCents:'2500000'},{receiptReference:'owner-1',payerReference:'homeowner',payerRole:'homeowner' as const,reportedStage:'reported_received' as const,reportedAmountCents:'500000',proposedAllocationCents:'500000'}]});

test('two reported payers can propose settlement of one debtor invoice without creating revenue',()=>{
 const result=illustrativePayerScenario(input());assert.equal(result.proposedAllocationCents,'3000000');assert.equal(result.remainingProposedInvoiceCents,'0');assert.equal(result.pendingSupplementCentsNotAddedByCalculation,'400000');
 assert.equal(result.debtorReference,'customer-1');assert.equal(result.receipts.length,2);assert.equal(result.financialEffect,'none');assert.equal(result.revenueCreated,false);assert.equal(result.receiptSettlement,'not_verified');
});
test('held or unknown funds remain unverified and proposed use is flagged',()=>{
 const initial=input(),scenario={...initial,receipts:[{...initial.receipts[0]!,reportedStage:'reported_held' as const}]};
 const result=illustrativePayerScenario(scenario);assert.equal(result.reportedHeldCents,'2500000');assert.equal(result.bankAvailability,'not_verified');assert.equal(result.remainingProposedInvoiceCents,null);assert.deepEqual(result.blockers,['held_receipt_proposed_for_allocation']);
});
test('rejects duplicate receipt references, excess allocation and malformed cents',()=>{
 const s=input();assert.throws(()=>illustrativePayerScenario({...s,receipts:[s.receipts[0]!,s.receipts[0]!]}));
 assert.throws(()=>illustrativePayerScenario({...s,invoiceCents:'2999999'}));
 assert.throws(()=>illustrativePayerScenario({...s,receipts:[{...s.receipts[0]!,proposedAllocationCents:'2500001'}]}));
 for(const amount of ['01','-1','1.0','1e3','1000000000000000'])assert.throws(()=>illustrativePayerScenario({...s,invoiceCents:amount}));
 assert.throws(()=>illustrativePayerScenario({...s,postingAuthorized:true} as Parameters<typeof illustrativePayerScenario>[0]));
});
