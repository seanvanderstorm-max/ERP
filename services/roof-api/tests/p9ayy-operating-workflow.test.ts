import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AYY Weekly total reconciliation \u00b7 Time from first field findings to completion", async () => {
  await checkMovementTotals("inspection-in-progress-to-completed", "in_progress", "completed");
});
