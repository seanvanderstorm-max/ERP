import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZQ Weekly total reconciliation \u00b7 Takeoffs awaiting quantity review", async () => {
  await checkMovementTotals("takeoff-review-ready-open", "review_ready", null);
});
