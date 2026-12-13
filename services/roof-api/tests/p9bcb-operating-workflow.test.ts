import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BCB Weekly total reconciliation \u00b7 Invoice matches returned for reconciliation", async () => {
  await checkMovementTotals("match-in-review-to-draft", "in_review", "draft");
});
