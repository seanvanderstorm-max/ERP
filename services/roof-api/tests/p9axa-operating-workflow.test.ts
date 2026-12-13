import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXA Weekly record movement \u00b7 Time to verify installed progress", async () => {
  await checkRecordMovement("progress-in-review-to-accepted", "in_review", "accepted");
});
