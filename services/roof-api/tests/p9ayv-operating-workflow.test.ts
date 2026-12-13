import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AYV Weekly total reconciliation \u00b7 Prepared proposals reopened for revision", async () => {
  await checkMovementTotals("proposal-prepared-to-draft", "prepared", "draft");
});
