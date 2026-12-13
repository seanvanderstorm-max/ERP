import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBK Weekly total reconciliation \u00b7 Job-cost sources waiting for verification", async () => {
  await checkMovementTotals("source-in-review-open", "in_review", null);
});
