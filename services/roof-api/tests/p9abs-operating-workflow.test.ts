import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ABS Weekly observations \u00b7 Time to approve a submitted estimate", async () => {
  await checkWeekStays("estimate-in-review-to-approved", "in_review", "approved");
});
