import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAE Weekly total reconciliation \u00b7 Unsubmitted material receipts", async () => {
  await checkMovementTotals("receipt-draft-open", "draft", null);
});
