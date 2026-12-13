import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBE Weekly total reconciliation \u00b7 Closeout packets returned for missing support", async () => {
  await checkMovementTotals("closeout-in-review-to-draft", "in_review", "draft");
});
