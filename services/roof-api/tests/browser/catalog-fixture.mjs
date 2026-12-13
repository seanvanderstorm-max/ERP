// Synthetic catalog responses for intercepted-browser regression fixtures only.
// No real records, keys, or network requests are used.
export function mockCatalogPage(url, rows, context) {
  const limit = Number(url.searchParams.get('limit') ?? '500');
  const cursor = url.searchParams.get('cursor')?.toLowerCase() ?? null;
  const scoped = rows.map(row => ({
    ...row,
    tenantId: context.tenantId,
    entityId: context.entityId,
    revision: row.revision ?? 1,
  })).sort((a,b) => a.id.toLowerCase().localeCompare(b.id.toLowerCase()));
  const remaining = scoped.filter(row => !cursor || row.id.toLowerCase() > cursor);
  const records = remaining.slice(0, limit);
  return {
    records,
    nextCursor: remaining.length > limit ? records.at(-1).id : null,
    catalogFingerprint: 'a'.repeat(64),
    scope: context,
  };
}

export function mockCatalogCheck(kinds, context) {
  return {scope: context, fingerprints: Object.fromEntries(kinds.map(kind => [kind, 'a'.repeat(64)]))};
}
