import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZP Weekly total reconciliation \u00b7 Takeoff processing failures after intake", async () => {
  await checkMovementTotals("takeoff-intake-to-failed", "intake", "failed");
});
