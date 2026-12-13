import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXN Weekly record movement \u00b7 Time to verify a job-cost source", async () => {
  await checkRecordMovement("source-in-review-to-accepted", "in_review", "accepted");
});
