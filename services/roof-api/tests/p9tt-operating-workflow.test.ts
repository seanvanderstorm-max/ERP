import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TT Time target review \u00b7 Time to approve a supplier invoice match", async () => {
  await checkTimeTarget("match-in-review-to-accepted", "in_review", "accepted");
});
