import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RI Time target review \u00b7 Takeoff processing failures after intake", async () => {
  await checkTimeTarget("takeoff-intake-to-failed", "intake", "failed");
});
