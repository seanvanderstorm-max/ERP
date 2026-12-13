import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBM Weekly total reconciliation \u00b7 Time to submit a job-cost allocation", async () => {
  await checkMovementTotals("allocation-draft-to-in-review", "draft", "in_review");
});
