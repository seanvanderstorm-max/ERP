import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TM Time target review \u00b7 Cost changes awaiting review", async () => {
  await checkTimeTarget("change-in-review-open", "in_review", null);
});
