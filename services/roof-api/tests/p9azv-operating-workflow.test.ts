import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZV Weekly total reconciliation \u00b7 Purchase orders waiting for review", async () => {
  await checkMovementTotals("order-in-review-open", "in_review", null);
});
