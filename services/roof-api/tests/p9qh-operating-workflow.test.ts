import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QH Time target review \u00b7 Time to approve a submitted estimate", async () => {
  await checkTimeTarget("estimate-in-review-to-approved", "in_review", "approved");
});
