import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZR Weekly total reconciliation \u00b7 Unrecovered takeoff failures", async () => {
  await checkMovementTotals("takeoff-failed-open", "failed", null);
});
