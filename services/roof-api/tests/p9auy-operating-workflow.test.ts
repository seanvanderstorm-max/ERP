import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AUY Weekly record movement \u00b7 Time to clear a proposal for delivery", async () => {
  await checkRecordMovement("proposal-in-review-to-prepared", "in_review", "prepared");
});
