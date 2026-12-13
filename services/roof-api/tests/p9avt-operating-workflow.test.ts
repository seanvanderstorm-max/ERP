import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVT Weekly record movement \u00b7 Time to verify extracted quantities", async () => {
  await checkRecordMovement("takeoff-review-ready-to-reviewed", "review_ready", "reviewed");
});
