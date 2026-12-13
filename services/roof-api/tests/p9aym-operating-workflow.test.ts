import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AYM Weekly record movement \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkRecordMovement("package-in-review-open", "in_review", null);
});
