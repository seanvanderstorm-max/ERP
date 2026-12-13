import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBU Weekly total reconciliation \u00b7 Time to submit a variance explanation", async () => {
  await checkMovementTotals("variance-draft-to-in-review", "draft", "in_review");
});
