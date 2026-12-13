import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADL Weekly observations \u00b7 Time to approve a discrepancy remedy", async () => {
  await checkWeekStays("case-in-review-to-accepted", "in_review", "accepted");
});
