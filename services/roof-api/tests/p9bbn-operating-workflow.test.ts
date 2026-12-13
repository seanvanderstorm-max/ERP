import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBN Weekly total reconciliation \u00b7 Time to approve cost coding", async () => {
  await checkMovementTotals("allocation-in-review-to-accepted", "in_review", "accepted");
});
