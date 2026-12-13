import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEM Weekly observations \u00b7 Time to verify a job-cost source", async () => {
  await checkWeekStays("source-in-review-to-accepted", "in_review", "accepted");
});
