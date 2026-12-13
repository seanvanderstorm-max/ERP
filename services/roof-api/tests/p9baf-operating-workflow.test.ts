import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAF Weekly total reconciliation \u00b7 Material receipts awaiting acceptance", async () => {
  await checkMovementTotals("receipt-in-review-open", "in_review", null);
});
