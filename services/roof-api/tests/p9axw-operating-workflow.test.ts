import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXW Weekly record movement \u00b7 Time to approve a cost change", async () => {
  await checkRecordMovement("change-in-review-to-accepted", "in_review", "accepted");
});
