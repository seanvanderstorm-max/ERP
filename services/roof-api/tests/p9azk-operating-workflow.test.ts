import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZK Weekly total reconciliation \u00b7 Time to convert an accepted contract to a job", async () => {
  await checkMovementTotals("contract-accepted-to-converted", "accepted", "converted");
});
