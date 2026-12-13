import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVV Weekly record movement \u00b7 Takeoffs awaiting quantity review", async () => {
  await checkRecordMovement("takeoff-review-ready-open", "review_ready", null);
});
