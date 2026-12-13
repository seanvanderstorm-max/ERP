import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RJ Time target review \u00b7 Takeoffs awaiting quantity review", async () => {
  await checkTimeTarget("takeoff-review-ready-open", "review_ready", null);
});
