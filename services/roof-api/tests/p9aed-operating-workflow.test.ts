import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AED Weekly observations \u00b7 Time to accept punch item evidence", async () => {
  await checkWeekStays("punch-in-review-to-accepted", "in_review", "accepted");
});
