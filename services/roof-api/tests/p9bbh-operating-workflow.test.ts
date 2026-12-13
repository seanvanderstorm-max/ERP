import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBH Weekly total reconciliation \u00b7 Time to submit a job-cost source", async () => {
  await checkMovementTotals("source-draft-to-in-review", "draft", "in_review");
});
