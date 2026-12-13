import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBC Weekly total reconciliation \u00b7 Time to assemble a job closeout", async () => {
  await checkMovementTotals("closeout-draft-to-in-review", "draft", "in_review");
});
