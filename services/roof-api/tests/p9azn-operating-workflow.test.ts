import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZN Weekly total reconciliation \u00b7 Time to produce a reviewable takeoff", async () => {
  await checkMovementTotals("takeoff-intake-to-review-ready", "intake", "review_ready");
});
