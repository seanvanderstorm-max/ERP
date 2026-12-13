import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TK Time target review \u00b7 Time to approve a cost change", async () => {
  await checkTimeTarget("change-in-review-to-accepted", "in_review", "accepted");
});
