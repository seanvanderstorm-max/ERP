const receiptGrants = ['material-receipts:read', 'purchasing:read', 'jobs:read', 'estimates:read',
  'inspections:read', 'customers:read', 'properties:read', 'documents:read'];

export const canReadMaterialReceipts = grants => receiptGrants.every(grant => grants.includes(grant));
export const canReadDeliveryCases = grants => grants.includes('delivery-resolution:read') && canReadMaterialReceipts(grants);

export function availableDiscrepancySources(sources, cases, receiptId) {
  const inUse = new Map();
  for (const record of cases) {
    if (record.state === 'voided') continue;
    if (!inUse.has(record.receiptId)) inUse.set(record.receiptId, new Set());
    inUse.get(record.receiptId).add(record.discrepancyKey);
  }
  return sources.filter(source => !receiptId || source.id === receiptId).map(source => ({
    ...source, discrepancies: source.discrepancies.filter(item => !inUse.get(source.id)?.has(item.key))
  })).filter(source => source.discrepancies.length);
}
