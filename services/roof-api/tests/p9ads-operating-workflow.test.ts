import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADS Weekly observations \u00b7 Crew plans awaiting scheduling approval", async () => {
  await checkWeekStays("plan-in-review-open", "in_review", null);
});
