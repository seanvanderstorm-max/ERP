import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZJ Weekly total reconciliation \u00b7 Time to accept a recorded contract", async () => {
  await checkMovementTotals("contract-recorded-to-accepted", "recorded", "accepted");
});
