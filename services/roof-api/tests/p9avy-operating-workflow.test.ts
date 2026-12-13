import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVY Weekly record movement \u00b7 Time to clear a purchase order for issuance", async () => {
  await checkRecordMovement("order-in-review-to-prepared", "in_review", "prepared");
});
