import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAD Weekly total reconciliation \u00b7 Material receipts returned for correction", async () => {
  await checkMovementTotals("receipt-in-review-to-draft", "in_review", "draft");
});
