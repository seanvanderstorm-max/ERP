import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBT Weekly total reconciliation \u00b7 Cost changes awaiting review", async () => {
  await checkMovementTotals("change-in-review-open", "in_review", null);
});
