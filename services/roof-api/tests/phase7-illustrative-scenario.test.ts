import {test} from 'node:test';
import assert from 'node:assert/strict';
import {illustrativePayerScenario} from '../src/claim-collections/payer-scenario.js';
import {illustrativeWip} from '../src/wip/illustrative-wip.js';

/** Synthetic arithmetic only: this does not exercise a persisted job, ledger or bank. */
test('declared split payers and forecast revision remain separate nonposting illustrations',()=>{
 const payment=illustrativePayerScenario({debtorReference:'customer',invoiceReference:'one-invoice',invoiceCents:'3000000',pendingSupplementCents:'400000',receipts:[
  {receiptReference:'carrier-check',payerReference:'carrier',payerRole:'carrier',reportedStage:'reported_received',reportedAmountCents:'2500000',proposedAllocationCents:'2500000'},
  {receiptReference:'homeowner-check',payerReference:'homeowner',payerRole:'homeowner',reportedStage:'reported_received',reportedAmountCents:'500000',proposedAllocationCents:'500000'}
 ]});
 assert.equal(payment.proposedAllocationCents,'3000000');assert.equal(payment.remainingProposedInvoiceCents,'0');
 assert.equal(payment.pendingSupplementCentsNotAddedByCalculation,'400000');assert.equal(payment.receiptSettlement,'not_verified');assert.equal(payment.financialEffect,'none');
 const input={policy:{status:'approved' as const,method:'cost_to_cost' as const,eligibleCostsReviewed:true,pendingChangeTreatment:'exclude' as const,evidenceReference:'synthetic policy'},approvedContractCents:'10000000',pendingChangeCents:'400000',eligibleActualCents:'3200000',eligibleForecastCents:'8000000',priorRecognizedCents:'0',grossBilledCents:'3000000',retainedIncludedInBilledCents:'0'};
 const first=illustrativeWip(input);assert.equal(first.status,'illustrative');if(first.status!=='illustrative')return;
 assert.equal(first.cumulativeEarnedCents,'4000000');assert.equal(first.earnedLessGrossBilledCents,'1000000');
 const revised=illustrativeWip({...input,eligibleForecastCents:'10000000',priorRecognizedCents:first.cumulativeEarnedCents});
 assert.equal(revised.status,'illustrative');if(revised.status!=='illustrative')return;
 assert.equal(revised.cumulativeEarnedCents,'3200000');assert.equal(revised.adjustmentFromPriorCents,'-800000');
 assert.equal(revised.postingAuthorized,false);assert.equal(revised.sourceAuthority,'caller_declared_unverified');assert.equal(payment.revenueCreated,false);
});

test('a reported held check is not presented as verified cash or a settled invoice',()=>{
 const result=illustrativePayerScenario({debtorReference:'customer',invoiceReference:'one-invoice',invoiceCents:'3000000',pendingSupplementCents:'0',receipts:[
  {receiptReference:'joint-check',payerReference:'carrier',payerRole:'carrier',reportedStage:'reported_held',reportedAmountCents:'2500000',proposedAllocationCents:'2500000'}
 ]});
 assert.deepEqual(result.blockers,['held_receipt_proposed_for_allocation']);assert.equal(result.remainingProposedInvoiceCents,null);
 assert.equal(result.bankAvailability,'not_verified');assert.equal(result.receiptSettlement,'not_verified');assert.equal(result.financialEffect,'none');
});
