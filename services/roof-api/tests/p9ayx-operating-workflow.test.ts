import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AYX Weekly total reconciliation \u00b7 Time from scheduling to first inspection work", async () => {
  await checkMovementTotals("inspection-scheduled-to-in-progress", "scheduled", "in_progress");
});
