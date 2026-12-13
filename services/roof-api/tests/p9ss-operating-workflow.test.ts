import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SS Time target review \u00b7 Time to accept punch item evidence", async () => {
  await checkTimeTarget("punch-in-review-to-accepted", "in_review", "accepted");
});
