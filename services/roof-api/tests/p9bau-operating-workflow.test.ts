import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAU Weekly total reconciliation \u00b7 Time to submit an installed progress review", async () => {
  await checkMovementTotals("progress-draft-to-in-review", "draft", "in_review");
});
