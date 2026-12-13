import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AXG Weekly record movement \u00b7 Punch evidence awaiting a reviewer", async () => {
  await checkRecordMovement("punch-in-review-open", "in_review", null);
});
