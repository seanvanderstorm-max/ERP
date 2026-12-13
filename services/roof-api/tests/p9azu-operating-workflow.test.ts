import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZU Weekly total reconciliation \u00b7 Purchase orders returned for correction", async () => {
  await checkMovementTotals("order-in-review-to-draft", "in_review", "draft");
});
