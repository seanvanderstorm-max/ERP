import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBI Weekly total reconciliation \u00b7 Time to verify a job-cost source", async () => {
  await checkMovementTotals("source-in-review-to-accepted", "in_review", "accepted");
});
