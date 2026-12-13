import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TO Time target review \u00b7 Time to clear a variance explanation", async () => {
  await checkTimeTarget("variance-in-review-to-accepted", "in_review", "accepted");
});
