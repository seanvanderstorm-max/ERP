import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZZ Weekly total reconciliation \u00b7 Orders with uncertain supplier dispatch", async () => {
  await checkMovementTotals("issue-uncertain-open", "uncertain", null);
});
