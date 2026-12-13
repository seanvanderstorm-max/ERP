import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAT Weekly total reconciliation \u00b7 Daily field reports awaiting supervisor review", async () => {
  await checkMovementTotals("field-in-review-open", "in_review", null);
});
