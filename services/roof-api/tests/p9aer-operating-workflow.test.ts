import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AER Weekly observations \u00b7 Time to approve cost coding", async () => {
  await checkWeekStays("allocation-in-review-to-accepted", "in_review", "accepted");
});
