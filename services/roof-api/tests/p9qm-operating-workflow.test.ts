import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QM Time target review \u00b7 Time to clear a proposal for delivery", async () => {
  await checkTimeTarget("proposal-in-review-to-prepared", "in_review", "prepared");
});
