import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIC Weekly outcomes \u00b7 Time to accept a job closeout packet", async () => {
  await checkWeekOutcomes("closeout-in-review-to-accepted", "in_review", "accepted");
});
