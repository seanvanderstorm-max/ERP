import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAZ Weekly total reconciliation \u00b7 Time to accept punch item evidence", async () => {
  await checkMovementTotals("punch-in-review-to-accepted", "in_review", "accepted");
});
