import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AJD Weekly outcomes \u00b7 Time to accept an accounting handoff", async () => {
  await checkWeekOutcomes("package-in-review-to-accepted", "in_review", "accepted");
});
