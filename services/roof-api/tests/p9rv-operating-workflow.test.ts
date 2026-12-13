import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RV Time target review \u00b7 Time to verify received materials", async () => {
  await checkTimeTarget("receipt-in-review-to-accepted", "in_review", "accepted");
});
