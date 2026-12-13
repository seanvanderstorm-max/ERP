import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZL Weekly total reconciliation \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkMovementTotals("contract-recorded-open", "recorded", null);
});
