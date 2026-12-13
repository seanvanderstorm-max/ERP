import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXS Weekly record movement \u00b7 Time to approve cost coding", async () => {
  await checkRecordMovement("allocation-in-review-to-accepted", "in_review", "accepted");
});
