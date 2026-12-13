import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZS Weekly total reconciliation \u00b7 Time to submit a purchase order", async () => {
  await checkMovementTotals("order-draft-to-in-review", "draft", "in_review");
});
