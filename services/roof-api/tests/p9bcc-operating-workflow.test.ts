import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BCC Weekly total reconciliation \u00b7 Invoice matches awaiting review", async () => {
  await checkMovementTotals("match-in-review-open", "in_review", null);
});
