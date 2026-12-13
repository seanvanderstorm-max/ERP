import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBX Weekly total reconciliation \u00b7 Cost variances awaiting reviewer action", async () => {
  await checkMovementTotals("variance-in-review-open", "in_review", null);
});
