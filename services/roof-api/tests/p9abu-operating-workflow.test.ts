import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ABU Weekly observations \u00b7 Estimates waiting for pricing approval", async () => {
  await checkWeekStays("estimate-in-review-open", "in_review", null);
});
