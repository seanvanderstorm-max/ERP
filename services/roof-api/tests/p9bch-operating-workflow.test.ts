import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BCH Weekly total reconciliation \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkMovementTotals("package-in-review-open", "in_review", null);
});
