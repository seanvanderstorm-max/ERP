import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAH Weekly total reconciliation \u00b7 Time to approve a discrepancy remedy", async () => {
  await checkMovementTotals("case-in-review-to-accepted", "in_review", "accepted");
});
