import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZX Weekly total reconciliation \u00b7 Time to record successful supplier dispatch", async () => {
  await checkMovementTotals("issue-processing-to-sent", "processing", "sent");
});
