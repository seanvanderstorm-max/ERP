import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZY Weekly total reconciliation \u00b7 Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkMovementTotals("issue-processing-to-acknowledged", "processing", "acknowledged");
});
