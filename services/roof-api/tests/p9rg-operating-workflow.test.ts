import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RG Time target review \u00b7 Time to produce a reviewable takeoff", async () => {
  await checkTimeTarget("takeoff-intake-to-review-ready", "intake", "review_ready");
});
