import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXI Weekly record movement \u00b7 Time to accept a job closeout packet", async () => {
  await checkRecordMovement("closeout-in-review-to-accepted", "in_review", "accepted");
});
