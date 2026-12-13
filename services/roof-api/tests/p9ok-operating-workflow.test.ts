import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OK Weekly comparison \u00b7 Time to approve a crew plan", async () => {
  await checkOperatingWeeks("plan-in-review-to-approved", "in_review", "approved");
});
