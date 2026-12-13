import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AYS Weekly total reconciliation \u00b7 Time to prepare a proposal for review", async () => {
  await checkMovementTotals("proposal-draft-to-in-review", "draft", "in_review");
});
