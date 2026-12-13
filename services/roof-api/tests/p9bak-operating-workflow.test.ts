import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAK Weekly total reconciliation \u00b7 Discrepancy remedies awaiting approval", async () => {
  await checkMovementTotals("case-in-review-open", "in_review", null);
});
