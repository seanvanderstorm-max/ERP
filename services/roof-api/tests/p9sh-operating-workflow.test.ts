import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SH Time target review \u00b7 Crew plans awaiting scheduling approval", async () => {
  await checkTimeTarget("plan-in-review-open", "in_review", null);
});
