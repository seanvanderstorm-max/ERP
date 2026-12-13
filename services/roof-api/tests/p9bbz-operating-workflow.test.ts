import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBZ Weekly total reconciliation \u00b7 Time to submit an invoice match", async () => {
  await checkMovementTotals("match-draft-to-in-review", "draft", "in_review");
});
