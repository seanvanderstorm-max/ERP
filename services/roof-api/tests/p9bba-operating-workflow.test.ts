import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBA Weekly total reconciliation \u00b7 Punch evidence returned for correction", async () => {
  await checkMovementTotals("punch-in-review-to-draft", "in_review", "draft");
});
