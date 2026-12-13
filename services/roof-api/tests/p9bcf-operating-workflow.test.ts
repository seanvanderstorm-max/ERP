import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BCF Weekly total reconciliation \u00b7 Accounting handoffs returned for correction", async () => {
  await checkMovementTotals("package-in-review-to-draft", "in_review", "draft");
});
