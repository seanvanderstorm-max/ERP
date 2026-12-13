export function currentManagementAllocation(history, account) {
  if (!account) return null;
  let current = null;
  const editions = new Map();
  for (const event of history) {
    if (event.result.accountAllocation?.account === account) {
      editions.set(event.sha256, event);
      current = event;
    } else if (event.action === 'withdraw_management_allocation' && event.data.account === account) {
      current = editions.get(event.result.restored?.sha256) ?? null;
    }
  }
  return current;
}
