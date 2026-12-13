import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AYQ Weekly total reconciliation \u00b7 Estimates waiting for pricing approval", async () => {
  await checkMovementTotals("estimate-in-review-open", "in_review", null);
});
