// Rank observed groups by the additional time they contributed across the two weeks.
export function reviewPriorities(groups, values) {
  const increases = groups.filter(([key]) => values[key]?.n > 0 && values[key].contribution > 0);
  const largest = Math.max(0, ...increases.map(([key]) => values[key].contribution));
  return increases.filter(([key]) => values[key].contribution === largest);
}
