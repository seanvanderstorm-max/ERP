import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZM Weekly total reconciliation \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkMovementTotals("contract-accepted-open", "accepted", null);
});
