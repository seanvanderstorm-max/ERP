import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHL Weekly outcomes \u00b7 Time to approve a crew plan", async () => {
  await checkWeekOutcomes("plan-in-review-to-approved", "in_review", "approved");
});
