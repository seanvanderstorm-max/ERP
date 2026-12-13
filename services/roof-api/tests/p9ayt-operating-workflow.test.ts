import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AYT Weekly total reconciliation \u00b7 Time to clear a proposal for delivery", async () => {
  await checkMovementTotals("proposal-in-review-to-prepared", "in_review", "prepared");
});
