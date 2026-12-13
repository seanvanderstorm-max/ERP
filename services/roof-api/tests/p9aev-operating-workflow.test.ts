import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEV Weekly observations \u00b7 Time to approve a cost change", async () => {
  await checkWeekStays("change-in-review-to-accepted", "in_review", "accepted");
});
