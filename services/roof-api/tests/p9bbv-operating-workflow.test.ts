import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBV Weekly total reconciliation \u00b7 Time to clear a variance explanation", async () => {
  await checkMovementTotals("variance-in-review-to-accepted", "in_review", "accepted");
});
