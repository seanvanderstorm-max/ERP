import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AYJ Weekly record movement \u00b7 Time to accept an accounting handoff", async () => {
  await checkRecordMovement("package-in-review-to-accepted", "in_review", "accepted");
});
