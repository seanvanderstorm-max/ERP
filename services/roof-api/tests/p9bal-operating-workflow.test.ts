import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAL Weekly total reconciliation \u00b7 Time to submit a crew plan", async () => {
  await checkMovementTotals("plan-draft-to-in-review", "draft", "in_review");
});
