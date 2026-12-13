import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZT Weekly total reconciliation \u00b7 Time to clear a purchase order for issuance", async () => {
  await checkMovementTotals("order-in-review-to-prepared", "in_review", "prepared");
});
