import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AWR Weekly record movement \u00b7 Time to approve a crew plan", async () => {
  await checkRecordMovement("plan-in-review-to-approved", "in_review", "approved");
});
