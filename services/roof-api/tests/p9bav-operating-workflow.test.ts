import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAV Weekly total reconciliation \u00b7 Time to verify installed progress", async () => {
  await checkMovementTotals("progress-in-review-to-accepted", "in_review", "accepted");
});
