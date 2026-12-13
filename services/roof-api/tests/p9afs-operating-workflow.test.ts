import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFS Weekly outcomes \u00b7 Time to clear a proposal for delivery", async () => {
  await checkWeekOutcomes("proposal-in-review-to-prepared", "in_review", "prepared");
});
