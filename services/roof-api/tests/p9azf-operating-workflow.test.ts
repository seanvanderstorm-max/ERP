import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZF Weekly total reconciliation \u00b7 Time from proposal view to signature", async () => {
  await checkMovementTotals("delivery-viewed-to-executed", "viewed", "executed");
});
