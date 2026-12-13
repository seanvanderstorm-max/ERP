import {dollarsToCents} from './supplement-format.mjs';

export function releaseAmountCents(input, outstandingCents) {
  const amount = dollarsToCents(input);
  if (BigInt(amount) <= 0n) throw Error('Enter a release amount greater than zero.');
  if (BigInt(amount) > BigInt(outstandingCents)) throw Error('The release exceeds the outstanding subcontract retainage.');
  return amount;
}

export function previewSubcontractHold(allocations, selectedIds, rateBps) {
  if (!Number.isInteger(rateBps) || rateBps < 1 || rateBps > 10000) return null;
  const selected = new Set(selectedIds);
  const rows = allocations.filter(row => selected.has(row.allocationId));
  if (!rows.length || rows.length !== selected.size) return null;

  let gross = 0n;
  let eligible = 0n;
  for (const row of rows) {
    gross += BigInt(row.totalCents);
    for (const line of row.lines) {
      if (line.category === 'subcontract') {
        eligible += BigInt(line.baseCents) - BigInt(line.discountCents);
      }
    }
  }
  if (eligible < 0n) eligible = 0n;
  const held = (eligible * BigInt(rateBps) + 5000n) / 10000n;
  return {grossCents: String(gross), eligibleCents: String(eligible), heldCents: String(held), payableNowCents: String(gross - held)};
}
