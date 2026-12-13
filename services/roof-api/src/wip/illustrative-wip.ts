/**
 * Pure, illustrative cost-to-cost arithmetic for controlled synthetic tests.
 * The caller-supplied policy declaration is not independently authenticated or
 * approved here. This is not an API, journal, accounting policy decision, or a
 * determination of eligible costs, contractual rights or production revenue.
 * It does not validate cutoffs, versions, taxes or stored-material eligibility.
 */
export type IllustrativeWipInput = {
  policy: {
    status: 'approved' | 'draft';
    method: 'cost_to_cost' | 'other';
    eligibleCostsReviewed: boolean;
    pendingChangeTreatment: 'exclude' | 'other';
    evidenceReference: string;
  };
  approvedContractCents: string;
  pendingChangeCents: string;
  eligibleActualCents: string;
  eligibleForecastCents: string;
  priorRecognizedCents: string;
  grossBilledCents: string;
  retainedIncludedInBilledCents: string;
};

type Result =
  | { status: 'needs_review'; reasons: string[]; financialEffect: 'none' }
  | { status: 'illustrative'; financialEffect: 'none'; sourceAuthority: 'caller_declared_unverified'; postingAuthorized: false; policyEvidenceReference: string;
      approvedContractCents: string; excludedPendingChangeCents: string;
      eligibleActualCents: string; eligibleForecastCents: string;
      priorRecognizedCents: string; cumulativeEarnedCents: string; adjustmentFromPriorCents: string;
      grossBilledCents: string; retainedIncludedInBilledCents: string;
      earnedLessGrossBilledCents: string };

const cents = (value: unknown): bigint => {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,14})$/.test(value)) throw Error('Invalid nonnegative integer cents');
  return BigInt(value);
};
const exactKeys = (value: unknown, keys: readonly string[]): boolean =>
  value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

export function costToCostEarnings(contract:bigint,actual:bigint,forecast:bigint){
  return (contract*actual+forecast/2n)/forecast;
}
export function illustrativeWip(input: IllustrativeWipInput): Result {
  if (!exactKeys(input,['policy','approvedContractCents','pendingChangeCents','eligibleActualCents','eligibleForecastCents','priorRecognizedCents','grossBilledCents','retainedIncludedInBilledCents']) ||
      !exactKeys(input.policy,['status','method','eligibleCostsReviewed','pendingChangeTreatment','evidenceReference'])) throw Error('Explicit illustrative policy and amounts required');
  const p = input.policy;
  if (!['approved', 'draft'].includes(p.status) || !['cost_to_cost', 'other'].includes(p.method) ||
      typeof p.eligibleCostsReviewed !== 'boolean' || !['exclude', 'other'].includes(p.pendingChangeTreatment) ||
      typeof p.evidenceReference !== 'string' || p.evidenceReference.length > 200) throw Error('Invalid illustrative policy declaration');
  const contract=cents(input.approvedContractCents), pending=cents(input.pendingChangeCents),
    actual=cents(input.eligibleActualCents), forecast=cents(input.eligibleForecastCents),
    prior=cents(input.priorRecognizedCents), billed=cents(input.grossBilledCents),
    retained=cents(input.retainedIncludedInBilledCents);
  if (retained > billed) throw Error('Retained amount included in billing cannot exceed gross billing');
  const reasons: string[] = [];
  if (p.status !== 'approved' || !p.evidenceReference.trim()) reasons.push('policy_not_approved_and_evidenced');
  if (p.method !== 'cost_to_cost') reasons.push('unsupported_recognition_method');
  if (!p.eligibleCostsReviewed) reasons.push('eligible_costs_not_reviewed');
  if (p.pendingChangeTreatment !== 'exclude') reasons.push('pending_change_treatment_not_supported');
  if (forecast === 0n) reasons.push('forecast_must_be_positive');
  if (forecast > 0n && actual > forecast) reasons.push('actual_exceeds_forecast');
  if (forecast > contract) reasons.push('loss_forecast_requires_review');
  // Over-contract cumulative declarations can arise after a price reduction or
  // from inconsistent source cutoffs. They need reconciliation, not an inferred
  // prior-period correction or an unqualified calculated adjustment.
  if (prior > contract) reasons.push('prior_recognition_exceeds_current_contract_review');
  if (billed > contract) reasons.push('gross_billing_exceeds_current_contract_review');
  if (reasons.length) return {status:'needs_review',reasons,financialEffect:'none'};
  // All values are nonnegative; round the cumulative estimate half-up to one cent.
  const earned=costToCostEarnings(contract,actual,forecast);
  return {status:'illustrative',financialEffect:'none',sourceAuthority:'caller_declared_unverified',postingAuthorized:false,policyEvidenceReference:p.evidenceReference,
    approvedContractCents:contract.toString(),excludedPendingChangeCents:pending.toString(),
    eligibleActualCents:actual.toString(),eligibleForecastCents:forecast.toString(),
    priorRecognizedCents:prior.toString(),cumulativeEarnedCents:earned.toString(),adjustmentFromPriorCents:(earned-prior).toString(),
    grossBilledCents:billed.toString(),retainedIncludedInBilledCents:retained.toString(),
    earnedLessGrossBilledCents:(earned-billed).toString()};
}
