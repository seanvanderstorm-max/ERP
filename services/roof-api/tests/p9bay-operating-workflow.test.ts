import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAY Weekly total reconciliation \u00b7 Time to submit punch item evidence", async () => {
  await checkMovementTotals("punch-draft-to-in-review", "draft", "in_review");
});
