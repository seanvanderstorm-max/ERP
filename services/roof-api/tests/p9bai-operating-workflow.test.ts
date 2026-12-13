import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAI Weekly total reconciliation \u00b7 Time to complete an approved supplier remedy", async () => {
  await checkMovementTotals("case-accepted-to-resolved", "accepted", "resolved");
});
