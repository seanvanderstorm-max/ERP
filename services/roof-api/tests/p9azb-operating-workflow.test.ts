import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZB Weekly total reconciliation \u00b7 Inspections with unfinished findings", async () => {
  await checkMovementTotals("inspection-in-progress-open", "in_progress", null);
});
