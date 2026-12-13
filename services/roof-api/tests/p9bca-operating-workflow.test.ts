import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BCA Weekly total reconciliation \u00b7 Time to approve a supplier invoice match", async () => {
  await checkMovementTotals("match-in-review-to-accepted", "in_review", "accepted");
});
