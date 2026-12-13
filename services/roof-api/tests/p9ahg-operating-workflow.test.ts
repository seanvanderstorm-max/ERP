import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHG Weekly outcomes \u00b7 Time to approve a discrepancy remedy", async () => {
  await checkWeekOutcomes("case-in-review-to-accepted", "in_review", "accepted");
});
