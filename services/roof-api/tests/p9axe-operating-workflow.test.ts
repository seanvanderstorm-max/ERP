import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXE Weekly record movement \u00b7 Time to accept punch item evidence", async () => {
  await checkRecordMovement("punch-in-review-to-accepted", "in_review", "accepted");
});
