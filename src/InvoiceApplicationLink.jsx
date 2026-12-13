import React, {useEffect, useState} from 'react';
import {invoiceApplicationStatus} from './lib/invoice-application-handoff.mjs';

export default function InvoiceApplicationLink({api, selection, onApply, onFailure, disabled}) {
  const [status, setStatus] = useState('loading'), [retry, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    api.request('/v1/cash-preparation/report', {signal:controller.signal}).then(report => {
      if (!controller.signal.aborted) setStatus(invoiceApplicationStatus(selection, report));
    }).catch(error => {
      if (controller.signal.aborted) return;
      setStatus('unavailable');
      if (error.status === 401 || error.status === 403) onFailure(error);
    });
    return () => controller.abort();
  }, [api, selection.invoiceId, selection.invoiceVersionId, selection.customerId, onFailure, retry]);
  if (status === 'eligible') return <button type="button" className="button secondary" disabled={disabled}
    onClick={() => onApply(selection)}>Prepare invoice application</button>;
  if (status === 'reserved') return <p>The full amount of this invoice is already reserved for applications.</p>;
  if (status === 'posting') return <p>Review and post this invoice edition in the customer AR ledger before preparing a payment application.</p>;
  if (status === 'unavailable') return <p role="status">Payment application availability could not be checked. <button type="button" disabled={disabled}
    className="text-button" onClick={() => refresh(value => value + 1)}>Retry availability</button></p>;
  return <p role="status">Checking payment application availability…</p>;
}
