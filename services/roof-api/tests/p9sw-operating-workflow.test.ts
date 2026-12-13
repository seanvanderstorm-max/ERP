import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SW Time target review \u00b7 Time to accept a job closeout packet", async () => {
  await checkTimeTarget("closeout-in-review-to-accepted", "in_review", "accepted");
});
