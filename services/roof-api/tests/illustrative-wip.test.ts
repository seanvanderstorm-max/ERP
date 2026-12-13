import {test} from 'node:test';
import assert from 'node:assert/strict';
import {illustrativeWip,type IllustrativeWipInput} from '../src/wip/illustrative-wip.js';

const input=():IllustrativeWipInput=>({policy:{status:'approved',method:'cost_to_cost',eligibleCostsReviewed:true,pendingChangeTreatment:'exclude',evidenceReference:'synthetic-policy-1'},approvedContractCents:'10000000',pendingChangeCents:'400000',eligibleActualCents:'3200000',eligibleForecastCents:'8000000',priorRecognizedCents:'0',grossBilledCents:'2500000',retainedIncludedInBilledCents:'250000'});

test('illustrative WIP uses reviewed eligible costs and excludes pending changes',()=>{
 const first=illustrativeWip(input());assert.equal(first.status,'illustrative');if(first.status!=='illustrative')return;
 assert.equal(first.cumulativeEarnedCents,'4000000');assert.equal(first.excludedPendingChangeCents,'400000');
 assert.equal(first.earnedLessGrossBilledCents,'1500000');assert.equal(first.retainedIncludedInBilledCents,'250000');
 const revised=illustrativeWip({...input(),eligibleForecastCents:'10000000',priorRecognizedCents:first.cumulativeEarnedCents});assert.equal(revised.status,'illustrative');if(revised.status!=='illustrative')return;
 assert.equal(revised.cumulativeEarnedCents,'3200000');assert.equal(revised.priorRecognizedCents,'4000000');assert.equal(revised.adjustmentFromPriorCents,'-800000');assert.equal(revised.financialEffect,'none');assert.equal(revised.sourceAuthority,'caller_declared_unverified');assert.equal(revised.postingAuthorized,false);
});

test('uncertain policy, unsupported progress, zero forecast and loss cases require review',()=>{
 const cases:IllustrativeWipInput[]=[{...input(),policy:{...input().policy,status:'draft'}},{...input(),policy:{...input().policy,evidenceReference:' '}},{...input(),policy:{...input().policy,eligibleCostsReviewed:false}},{...input(),policy:{...input().policy,method:'other'}},{...input(),policy:{...input().policy,pendingChangeTreatment:'other'}},{...input(),eligibleForecastCents:'0'},{...input(),eligibleActualCents:'9000000'},{...input(),eligibleForecastCents:'10000001'}];
 for(const candidate of cases){const result=illustrativeWip(candidate);assert.equal(result.status,'needs_review');assert.equal(result.financialEffect,'none');assert.equal('cumulativeEarnedCents' in result,false);}
});

test('arithmetic rounds to cents and rejects invalid values and double-counted retainage',()=>{
 const result=illustrativeWip({...input(),approvedContractCents:'100',eligibleActualCents:'1',eligibleForecastCents:'8',grossBilledCents:'0',retainedIncludedInBilledCents:'0'});
 assert.equal(result.status,'illustrative');if(result.status==='illustrative')assert.equal(result.cumulativeEarnedCents,'13');
 for(const value of ['-1','01','1.0','1e3','', '1000000000000000'])assert.throws(()=>illustrativeWip({...input(),eligibleActualCents:value}));
 assert.throws(()=>illustrativeWip({...input(),grossBilledCents:'99',retainedIncludedInBilledCents:'100'}));
 assert.throws(()=>illustrativeWip({...input(),productionPosting:true} as IllustrativeWipInput));
 assert.throws(()=>illustrativeWip({...input(),policy:{...input().policy,automaticRecognition:true}} as IllustrativeWipInput));
});

test('over-contract prior recognition or billing require reconciliation instead of an inferred adjustment',()=>{
 for(const [changes,reason] of [
  [{priorRecognizedCents:'10000001'},'prior_recognition_exceeds_current_contract_review'],
  [{grossBilledCents:'10000001'},'gross_billing_exceeds_current_contract_review'],
 ] as const){
  const result=illustrativeWip({...input(),...changes});
  assert.equal(result.status,'needs_review');
  if(result.status!=='needs_review')throw Error('Expected review');
  assert.ok(result.reasons.includes(reason));
  assert.equal('adjustmentFromPriorCents' in result,false);
  assert.equal('earnedLessGrossBilledCents' in result,false);
  assert.equal(result.financialEffect,'none');
 }
 // Equality at the declared contract limit is not an over-contract exception.
 const equal=illustrativeWip({...input(),priorRecognizedCents:'10000000',grossBilledCents:'10000000'});
 assert.equal(equal.status,'illustrative');
});
