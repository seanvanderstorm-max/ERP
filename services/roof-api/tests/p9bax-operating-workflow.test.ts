import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAX Weekly total reconciliation \u00b7 Installed progress awaiting verification", async () => {
  await checkMovementTotals("progress-in-review-open", "in_review", null);
});
