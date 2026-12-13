import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BCE Weekly total reconciliation \u00b7 Time to accept an accounting handoff", async () => {
  await checkMovementTotals("package-in-review-to-accepted", "in_review", "accepted");
});
