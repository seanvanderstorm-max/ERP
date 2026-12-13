import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AYW Weekly total reconciliation \u00b7 Proposals awaiting a reviewer", async () => {
  await checkMovementTotals("proposal-in-review-open", "in_review", null);
});
