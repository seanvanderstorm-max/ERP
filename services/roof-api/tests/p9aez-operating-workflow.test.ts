import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEZ Weekly observations \u00b7 Time to clear a variance explanation", async () => {
  await checkWeekStays("variance-in-review-to-accepted", "in_review", "accepted");
});
