import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SF Time target review \u00b7 Time to approve a crew plan", async () => {
  await checkTimeTarget("plan-in-review-to-approved", "in_review", "approved");
});
