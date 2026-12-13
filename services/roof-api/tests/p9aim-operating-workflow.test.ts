import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIM Weekly outcomes \u00b7 Time to approve cost coding", async () => {
  await checkWeekOutcomes("allocation-in-review-to-accepted", "in_review", "accepted");
});
