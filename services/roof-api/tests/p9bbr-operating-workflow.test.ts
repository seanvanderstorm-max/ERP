import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBR Weekly total reconciliation \u00b7 Time to approve a cost change", async () => {
  await checkMovementTotals("change-in-review-to-accepted", "in_review", "accepted");
});
