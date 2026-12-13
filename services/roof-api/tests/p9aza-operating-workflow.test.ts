import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZA Weekly total reconciliation \u00b7 Inspection appointments cancelled before field work", async () => {
  await checkMovementTotals("inspection-scheduled-to-cancelled", "scheduled", "cancelled");
});
