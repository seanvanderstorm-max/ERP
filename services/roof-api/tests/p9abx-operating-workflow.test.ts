import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ABX Weekly observations \u00b7 Time to clear a proposal for delivery", async () => {
  await checkWeekStays("proposal-in-review-to-prepared", "in_review", "prepared");
});
