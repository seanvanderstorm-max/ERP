import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAB Weekly total reconciliation \u00b7 Time to submit a material receipt", async () => {
  await checkMovementTotals("receipt-draft-to-in-review", "draft", "in_review");
});
