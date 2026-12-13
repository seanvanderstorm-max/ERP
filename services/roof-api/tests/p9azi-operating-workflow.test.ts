import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZI Weekly total reconciliation \u00b7 Viewed proposals awaiting a decision", async () => {
  await checkMovementTotals("delivery-viewed-open", "viewed", null);
});
