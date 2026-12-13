import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AYO Weekly total reconciliation \u00b7 Time to approve a submitted estimate", async () => {
  await checkMovementTotals("estimate-in-review-to-approved", "in_review", "approved");
});
