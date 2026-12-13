import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADG Weekly observations \u00b7 Time to verify received materials", async () => {
  await checkWeekStays("receipt-in-review-to-accepted", "in_review", "accepted");
});
