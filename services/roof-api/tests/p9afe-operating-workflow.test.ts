import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AFE Weekly observations \u00b7 Time to approve a supplier invoice match", async () => {
  await checkWeekStays("match-in-review-to-accepted", "in_review", "accepted");
});
