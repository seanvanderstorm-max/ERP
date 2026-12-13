import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AYN Weekly total reconciliation \u00b7 Time to submit an estimate", async () => {
  await checkMovementTotals("estimate-draft-to-in-review", "draft", "in_review");
});
