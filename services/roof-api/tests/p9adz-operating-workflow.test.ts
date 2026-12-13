import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADZ Weekly observations \u00b7 Time to verify installed progress", async () => {
  await checkWeekStays("progress-in-review-to-accepted", "in_review", "accepted");
});
