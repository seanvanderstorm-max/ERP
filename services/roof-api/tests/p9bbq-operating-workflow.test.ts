import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BBQ Weekly total reconciliation \u00b7 Time to submit a cost change", async () => {
  await checkMovementTotals("change-draft-to-in-review", "draft", "in_review");
});
