import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAC Weekly total reconciliation \u00b7 Time to verify received materials", async () => {
  await checkMovementTotals("receipt-in-review-to-accepted", "in_review", "accepted");
});
