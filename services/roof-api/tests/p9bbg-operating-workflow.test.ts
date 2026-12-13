import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBG Weekly total reconciliation \u00b7 Closeouts awaiting independent review", async () => {
  await checkMovementTotals("closeout-in-review-open", "in_review", null);
});
