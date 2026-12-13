import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAR Weekly total reconciliation \u00b7 Daily reports returned to the field", async () => {
  await checkMovementTotals("field-in-review-to-draft", "in_review", "draft");
});
