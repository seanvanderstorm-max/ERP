import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVS Weekly record movement \u00b7 Time to produce a reviewable takeoff", async () => {
  await checkRecordMovement("takeoff-intake-to-review-ready", "intake", "review_ready");
});
