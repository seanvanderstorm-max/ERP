import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBO Weekly total reconciliation \u00b7 Cost allocations returned for recoding", async () => {
  await checkMovementTotals("allocation-in-review-to-draft", "in_review", "draft");
});
