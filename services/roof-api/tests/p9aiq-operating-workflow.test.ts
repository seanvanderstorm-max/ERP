import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIQ Weekly outcomes \u00b7 Time to approve a cost change", async () => {
  await checkWeekOutcomes("change-in-review-to-accepted", "in_review", "accepted");
});
