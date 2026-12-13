import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZD Weekly total reconciliation \u00b7 Time from authorization to sending", async () => {
  await checkMovementTotals("delivery-authorized-to-sent", "authorized", "sent");
});
