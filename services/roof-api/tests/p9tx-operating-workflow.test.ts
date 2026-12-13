import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TX Time target review \u00b7 Time to accept an accounting handoff", async () => {
  await checkTimeTarget("package-in-review-to-accepted", "in_review", "accepted");
});
