import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAJ Weekly total reconciliation \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkMovementTotals("case-accepted-open", "accepted", null);
});
