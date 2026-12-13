import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVU Weekly record movement \u00b7 Takeoff processing failures after intake", async () => {
  await checkRecordMovement("takeoff-intake-to-failed", "intake", "failed");
});
