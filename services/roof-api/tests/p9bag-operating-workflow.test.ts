import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAG Weekly total reconciliation \u00b7 Time to submit a supplier discrepancy", async () => {
  await checkMovementTotals("case-draft-to-in-review", "draft", "in_review");
});
