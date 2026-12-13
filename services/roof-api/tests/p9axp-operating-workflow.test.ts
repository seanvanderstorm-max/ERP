import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXP Weekly record movement \u00b7 Job-cost sources waiting for verification", async () => {
  await checkRecordMovement("source-in-review-open", "in_review", null);
});
