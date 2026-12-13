import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBW Weekly total reconciliation \u00b7 Variance explanations returned to the preparer", async () => {
  await checkMovementTotals("variance-in-review-to-draft", "in_review", "draft");
});
