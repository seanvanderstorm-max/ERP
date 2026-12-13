import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZC Weekly total reconciliation \u00b7 Time to authorize a prepared delivery", async () => {
  await checkMovementTotals("delivery-prepared-to-authorized", "prepared", "authorized");
});
