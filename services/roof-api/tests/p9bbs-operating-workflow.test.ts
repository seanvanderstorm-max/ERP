import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBS Weekly total reconciliation \u00b7 Cost changes returned for clarification", async () => {
  await checkMovementTotals("change-in-review-to-draft", "in_review", "draft");
});
