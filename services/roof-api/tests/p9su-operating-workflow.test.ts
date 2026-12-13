import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SU Time target review \u00b7 Punch evidence awaiting a reviewer", async () => {
  await checkTimeTarget("punch-in-review-open", "in_review", null);
});
