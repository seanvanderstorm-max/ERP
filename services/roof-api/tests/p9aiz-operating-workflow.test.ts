import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIZ Weekly outcomes \u00b7 Time to approve a supplier invoice match", async () => {
  await checkWeekOutcomes("match-in-review-to-accepted", "in_review", "accepted");
});
