import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACS Weekly observations \u00b7 Time to verify extracted quantities", async () => {
  await checkWeekStays("takeoff-review-ready-to-reviewed", "review_ready", "reviewed");
});
