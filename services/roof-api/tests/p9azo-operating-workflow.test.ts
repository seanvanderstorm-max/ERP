import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZO Weekly total reconciliation \u00b7 Time to verify extracted quantities", async () => {
  await checkMovementTotals("takeoff-review-ready-to-reviewed", "review_ready", "reviewed");
});
