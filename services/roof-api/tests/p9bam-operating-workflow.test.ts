import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAM Weekly total reconciliation \u00b7 Time to approve a crew plan", async () => {
  await checkMovementTotals("plan-in-review-to-approved", "in_review", "approved");
});
