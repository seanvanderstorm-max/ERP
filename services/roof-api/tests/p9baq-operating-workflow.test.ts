import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAQ Weekly total reconciliation \u00b7 Time to accept crew production records", async () => {
  await checkMovementTotals("field-in-review-to-accepted", "in_review", "accepted");
});
