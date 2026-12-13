import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SO Time target review \u00b7 Time to verify installed progress", async () => {
  await checkTimeTarget("progress-in-review-to-accepted", "in_review", "accepted");
});
