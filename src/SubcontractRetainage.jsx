import React, {useState} from 'react';
import {displayRate, readRate, signedDollars} from './lib/progress-retainage.mjs';
import {previewSubcontractHold} from './lib/subcontract-retainage.mjs';

function Amounts({grossCents, hold, releasedCents}) {
  const released = BigInt(releasedCents ?? 0);
  return <div className="estimate-total-grid">
    {[
      ['Gross subcontract bill', grossCents],
      ['Eligible subcontract work', hold.eligibleCents],
      ...(released > 0n ? [
        ['Originally held', hold.heldCents],
        ['Approved releases', String(released)],
        ['Outstanding subcontract retainage', String(BigInt(hold.heldCents) - released)],
        ['Payable after releases', String(BigInt(hold.payableNowCents) + released)],
      ] : [
        ['Subcontract retainage held', hold.heldCents],
        ['Payable before applications', hold.payableNowCents],
      ]),
    ].map(([label, amount]) => <div key={label}><small>{label}</small><strong>{signedDollars(amount)}</strong></div>)}
  </div>;
}

export function SubcontractHoldFacts({grossCents, hold, releasedCents}) {
  if (!hold) return null;
  return <section aria-label="Subcontractor retainage">
    <h4>Subcontractor retainage</h4>
    <p>{hold.agreementReference} · {displayRate(hold.rateBps)}% of eligible subcontract work</p>
    <Amounts grossCents={grossCents} hold={hold} releasedCents={releasedCents}/>
  </section>;
}

function HoldTerms({terms, onChange, allocations, selectedIds}) {
  const [rate, setRate] = useState(() => terms.rateBps ? displayRate(terms.rateBps) : '');
  const preview = previewSubcontractHold(allocations, selectedIds, terms.rateBps);
  return <>
    <label>Subcontract reference<input required maxLength={200} value={terms.agreementReference}
      onChange={event => onChange({...terms, agreementReference: event.target.value})}/></label>
    <label>Subcontract retainage percent<input required inputMode="decimal" type="number" min="0.01" max="100" step="0.01" value={rate}
      onChange={event => {
        const nextRate = event.target.value;
        setRate(nextRate);
        const bps = readRate(nextRate);
        event.target.setCustomValidity(bps > 0 ? '' : 'Enter a percentage from 0.01 to 100 with up to two decimal places.');
        onChange({...terms, rateBps: bps});
      }}/></label>
    <p>The hold applies to subcontract work after discounts. Freight, tax and other cost categories are excluded.</p>
    {preview && <Amounts grossCents={preview.grossCents} hold={preview}/>}
    {preview?.eligibleCents === '0' && <p role="status">Select an allocation with eligible subcontract work to record a hold.</p>}
  </>;
}

export function SubcontractHoldFields({terms, onChange, acceptedHold, allocations, selectedIds}) {
  return <fieldset>
    <legend>Subcontractor payment terms</legend>
    <label className="crm-check"><input type="checkbox" checked={!!terms} disabled={!!acceptedHold}
      onChange={event => onChange(event.target.checked ? {rateBps: null, agreementReference: ''} : null)}/>
      Hold subcontractor retainage</label>
    {terms && <HoldTerms {...{terms, onChange, allocations, selectedIds}}/>}
    {acceptedHold && <p>Previously accepted retainage held on this bill is {signedDollars(acceptedHold.heldCents)}.</p>}
  </fieldset>;
}
