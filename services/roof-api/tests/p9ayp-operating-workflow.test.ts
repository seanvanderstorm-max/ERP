import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AYP Weekly total reconciliation \u00b7 Estimate reviews returned for changes", async () => {
  await checkMovementTotals("estimate-in-review-to-draft", "in_review", "draft");
});
