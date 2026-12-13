import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBB Weekly total reconciliation \u00b7 Punch evidence awaiting a reviewer", async () => {
  await checkMovementTotals("punch-in-review-open", "in_review", null);
});
