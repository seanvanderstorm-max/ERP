import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AYR Weekly total reconciliation \u00b7 Age of unsubmitted estimate drafts", async () => {
  await checkMovementTotals("estimate-draft-open", "draft", null);
});
