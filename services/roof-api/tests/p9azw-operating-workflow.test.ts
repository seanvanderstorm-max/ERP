import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZW Weekly total reconciliation \u00b7 Time to queue an authorized supplier order", async () => {
  await checkMovementTotals("issue-authorized-to-queued", "authorized", "queued");
});
