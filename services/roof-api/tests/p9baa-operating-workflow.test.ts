import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAA Weekly total reconciliation \u00b7 Issued orders awaiting acknowledgement", async () => {
  await checkMovementTotals("issue-sent-open", "sent", null);
});
