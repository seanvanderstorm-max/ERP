import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TG Time target review \u00b7 Time to approve cost coding", async () => {
  await checkTimeTarget("allocation-in-review-to-accepted", "in_review", "accepted");
});
