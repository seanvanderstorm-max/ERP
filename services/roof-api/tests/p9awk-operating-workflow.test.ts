import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWK Weekly record movement \u00b7 Material receipts awaiting acceptance", async () => {
  await checkRecordMovement("receipt-in-review-open", "in_review", null);
});
