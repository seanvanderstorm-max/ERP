import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBD Weekly total reconciliation \u00b7 Time to accept a job closeout packet", async () => {
  await checkMovementTotals("closeout-in-review-to-accepted", "in_review", "accepted");
});
