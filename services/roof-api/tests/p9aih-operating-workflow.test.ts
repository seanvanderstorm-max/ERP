import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIH Weekly outcomes \u00b7 Time to verify a job-cost source", async () => {
  await checkWeekOutcomes("source-in-review-to-accepted", "in_review", "accepted");
});
