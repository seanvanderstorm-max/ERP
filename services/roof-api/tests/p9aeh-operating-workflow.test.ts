import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEH Weekly observations \u00b7 Time to accept a job closeout packet", async () => {
  await checkWeekStays("closeout-in-review-to-accepted", "in_review", "accepted");
});
