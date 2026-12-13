import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TB Time target review \u00b7 Time to verify a job-cost source", async () => {
  await checkTimeTarget("source-in-review-to-accepted", "in_review", "accepted");
});
