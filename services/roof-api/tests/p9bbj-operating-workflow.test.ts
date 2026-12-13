import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBJ Weekly total reconciliation \u00b7 Job-cost sources returned for correction", async () => {
  await checkMovementTotals("source-in-review-to-draft", "in_review", "draft");
});
