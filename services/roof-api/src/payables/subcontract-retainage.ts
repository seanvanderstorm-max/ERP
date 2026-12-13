import type {V} from '../material-receipts/calculation.js';
import {fail} from '../purchasing/issuance-contract.js';

export function subcontractTerms(kind:string, value:unknown) {
  const terms = value as V | null;
  if (kind !== 'bill' || !terms || typeof terms !== 'object' || Array.isArray(terms) ||
      Object.keys(terms).some(k => k !== 'rateBps' && k !== 'agreementReference') ||
      !Number.isSafeInteger(terms.rateBps) || terms.rateBps < 1 || terms.rateBps > 10000 ||
      typeof terms.agreementReference !== 'string' || !terms.agreementReference.trim() ||
      terms.agreementReference.length > 200 || /[\x00-\x1f\x7f]/.test(terms.agreementReference)) {
    fail('INVALID_PAYABLE', 400, 'Subcontract retainage requires a bill, an agreement reference and a rate from 1 to 10,000 basis points');
  }
  return {rateBps: terms!.rateBps as number, agreementReference: terms!.agreementReference.trim() as string};
}

/** Apply the agreed rate once to discounted subcontract work. Tax and freight remain currently payable. */
export function calculateSubcontractRetainage(terms:V, lines:V[], gross:bigint) {
  const basis = lines.filter(line => line.category === 'subcontract')
    .reduce((sum, line) => sum + BigInt(line.baseCents) - BigInt(line.discountCents), 0n);
  const eligible = basis > 0n ? basis : 0n;
  const held = (eligible * BigInt(terms.rateBps) + 5000n) / 10000n;
  return {rateBps: terms.rateBps, agreementReference: terms.agreementReference,
    eligibleCents: eligible.toString(), heldCents: held.toString(), payableNowCents: (gross - held).toString()};
}

/** Existing accepted holds can grow, but paying or releasing them requires a separate workflow. */
export function preservesSubcontractHold(previous:V | undefined, current:V) {
  const oldHold = previous?.subcontractRetainage;
  const newHold = current.subcontractRetainage;
  return !oldHold || !!newHold && BigInt(newHold.heldCents) >= BigInt(oldHold.heldCents);
}

export function payableCapacity(calculation:V) {
  if (calculation.subcontractRetainage) return BigInt(calculation.subcontractRetainage.payableNowCents);
  const total = BigInt(calculation.totalCents);
  return total < 0n ? -total : total;
}
