import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAO Weekly total reconciliation \u00b7 Crew plans awaiting scheduling approval", async () => {
  await checkMovementTotals("plan-in-review-open", "in_review", null);
});
