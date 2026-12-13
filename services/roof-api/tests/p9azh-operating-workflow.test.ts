import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZH Weekly total reconciliation \u00b7 Sent proposals awaiting a first response", async () => {
  await checkMovementTotals("delivery-sent-open", "sent", null);
});
