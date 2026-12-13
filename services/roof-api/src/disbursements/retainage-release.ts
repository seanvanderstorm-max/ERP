import type {V} from '../material-receipts/calculation.js';

/** Only accepted releases follow the underlying bill through later payable revisions. */
export function acceptedReleaseClaims(records:V[], billIds:Set<string>, excludeId:string|null=null, throughDate?:string):V[] {
  const claims:V[] = [];
  for (const record of records) {
    if (record.root.kind !== 'retainage_release' || !record.effective || record.id === excludeId) continue;
    const {data} = record.effective.snapshot;
    if (!billIds.has(data.billId) || (throughDate && data.releaseDate > throughDate)) continue;
    claims.push({id:record.id, versionId:record.effective.versionId, sha256:record.effective.sha256,
      billId:data.billId, amountCents:data.amountCents, releaseDate:data.releaseDate});
  }
  return claims;
}

export function releasedForBill(claims:V[]|undefined, billId:string):bigint {
  return (claims ?? []).reduce((sum, claim) =>
    claim.billId === billId ? sum + BigInt(claim.amountCents) : sum, 0n);
}

/** A backdated allocation must fit on its effective date and leave room for later accepted allocations. */
export function billHeadroomAt(base:bigint, billId:string, day:string, applications:V[], releases:V[]):bigint {
  const daily = new Map<string,bigint>([[day,0n]]);
  const change = (date:string,cents:bigint) => daily.set(date,(daily.get(date) ?? 0n) + cents);
  for (const release of releases) {
    if (release.billId === billId) change(release.releaseDate,BigInt(release.amountCents));
  }
  for (const application of applications) {
    const line = application.allocations.find((a:V) => a.billId === billId);
    if (line) change(application.applicationDate,-BigInt(line.amountCents));
  }
  let balance=base, available:bigint|null=null;
  for (const date of [...daily.keys()].sort()) {
    balance += daily.get(date)!;
    if (date >= day && (available === null || balance < available)) available=balance;
  }
  return available!;
}
