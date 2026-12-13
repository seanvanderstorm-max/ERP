import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AYU Weekly total reconciliation \u00b7 Proposals returned for rewriting", async () => {
  await checkMovementTotals("proposal-in-review-to-draft", "in_review", "draft");
});
