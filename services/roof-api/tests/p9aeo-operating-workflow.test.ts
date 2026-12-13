import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEO Weekly observations \u00b7 Job-cost sources waiting for verification", async () => {
  await checkWeekStays("source-in-review-open", "in_review", null);
});
