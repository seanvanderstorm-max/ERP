import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADQ Weekly observations \u00b7 Time to approve a crew plan", async () => {
  await checkWeekStays("plan-in-review-to-approved", "in_review", "approved");
});
