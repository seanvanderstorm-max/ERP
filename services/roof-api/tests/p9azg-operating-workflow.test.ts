import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZG Weekly total reconciliation \u00b7 Viewed proposals declined", async () => {
  await checkMovementTotals("delivery-viewed-to-declined", "viewed", "declined");
});
