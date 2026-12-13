import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBP Weekly total reconciliation \u00b7 Cost allocations awaiting approval", async () => {
  await checkMovementTotals("allocation-in-review-open", "in_review", null);
});
