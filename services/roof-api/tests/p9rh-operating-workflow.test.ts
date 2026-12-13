import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RH Time target review \u00b7 Time to verify extracted quantities", async () => {
  await checkTimeTarget("takeoff-review-ready-to-reviewed", "review_ready", "reviewed");
});
