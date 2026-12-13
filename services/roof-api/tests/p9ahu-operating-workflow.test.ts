import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHU Weekly outcomes \u00b7 Time to verify installed progress", async () => {
  await checkWeekOutcomes("progress-in-review-to-accepted", "in_review", "accepted");
});
