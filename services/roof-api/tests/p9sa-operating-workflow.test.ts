import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SA Time target review \u00b7 Time to approve a discrepancy remedy", async () => {
  await checkTimeTarget("case-in-review-to-accepted", "in_review", "accepted");
});
