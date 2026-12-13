import {uid} from './collection-applications.mjs';

export function acceptedInvoiceSelection(record, versions) {
  if (record?.kind !== 'invoice' || record.state !== 'accepted') return null;
  const version = versions.find(item => item.action === 'accept' && item.number === record.effectiveRevision);
  const customerId = record.packet?.customer?.id;
  if (!uid(record.id) || !uid(version?.id) || !uid(customerId)) return null;
  return {invoiceId:record.id, invoiceVersionId:version.id, customerId};
}

export function invoiceApplicationStatus(selection, report) {
  const row = report?.invoices?.find(item => item.id === selection.invoiceId &&
    item.versionId === selection.invoiceVersionId && item.customerId === selection.customerId);
  if (row?.sourceStatus !== 'current_version_posted') return 'posting';
  if (typeof row.remainingPreparationCents !== 'string' || !/^(0|[1-9]\d*)$/.test(row.remainingPreparationCents)) return 'unavailable';
  return row.remainingPreparationCents === '0' ? 'reserved' : 'eligible';
}

export function invoiceApplicationDraft(selection, sources, report) {
  const posted = sources.billing.find(item => item.kind === 'invoice' && item.id === selection.invoiceId &&
    item.version_id === selection.invoiceVersionId && item.customer_id === selection.customerId);
  if (!posted || invoiceApplicationStatus(selection, report) !== 'eligible') return null;
  return {customerId:selection.customerId, allocations:[{invoiceId:posted.id,invoiceVersionId:posted.version_id,amountCents:'0'}]};
}
