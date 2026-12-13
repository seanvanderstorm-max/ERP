import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWH Weekly record movement \u00b7 Time to verify received materials", async () => {
  await checkRecordMovement("receipt-in-review-to-accepted", "in_review", "accepted");
});
