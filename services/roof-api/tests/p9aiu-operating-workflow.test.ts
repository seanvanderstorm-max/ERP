import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIU Weekly outcomes \u00b7 Time to clear a variance explanation", async () => {
  await checkWeekOutcomes("variance-in-review-to-accepted", "in_review", "accepted");
});
