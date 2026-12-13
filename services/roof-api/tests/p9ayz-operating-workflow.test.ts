import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AYZ Weekly total reconciliation \u00b7 Completed inspections reopened", async () => {
  await checkMovementTotals("inspection-completed-to-in-progress", "completed", "in_progress");
});
